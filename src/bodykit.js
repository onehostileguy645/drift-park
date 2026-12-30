// bodykit.js — инструменты кузовщика: сглаживание чертёжных кривых, сетка по формуле, вырезы по контуру, молдинги.
// Кузов задан функцией f(x, y, z): меньше нуля — внутри, ноль — поверхность. Сетка строится сама и сгущается там, где
// поверхность гнётся, а нормали берутся из формулы, поэтому блики ровные и не зависят от треугольников
import * as THREE from 'three';
import { clamp, lerp } from './util.js';

// Плавная кривая по точкам, снятым с чертежа. Точки дрожат на пару миллиметров, а в блестящей краске видна каждая волна,
// поэтому кривая не проходит через них, а проводится рядом: B-сплайн, у которого штрафуются изгибы. n — сколько отрезков, lam — жёсткость
export function fair(pts, n = 16, lam = 0.02) {
  const t0 = Math.min(...pts.map(p => p[0])), t1 = Math.max(...pts.map(p => p[0])), h = (t1 - t0) / n, K = n + 3, A = Array.from({ length: K }, () => new Float64Array(K + 1));
  const B = f => { const g = 1 - f; return [g * g * g / 6, (3 * f * f * f - 6 * f * f + 4) / 6, (3 * g * g * g - 6 * g * g + 4) / 6, f * f * f / 6]; };
  for (const [t, v, w = 1] of pts) { const u = clamp((t - t0) / h, 0, n), i = Math.min(n - 1, Math.floor(u)), b = B(u - i); for (let a = 0; a < 4; a++) { for (let c = 0; c < 4; c++) A[i + a][i + c] += w * b[a] * b[c]; A[i + a][K] += w * b[a] * v; } }
  for (let i = 0; i < K - 2; i++) for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) A[i + a][i + c] += lam * [1, -2, 1][a] * [1, -2, 1][c];
  for (let i = 0; i < K; i++) { let p = i; for (let r = i + 1; r < K; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; for (let r = i + 1; r < K; r++) { const q = A[r][i] / A[i][i]; if (q) for (let c = i; c <= K; c++) A[r][c] -= q * A[i][c]; } }
  const C = new Float64Array(K); for (let i = K - 1; i >= 0; i--) { let s = A[i][K]; for (let c = i + 1; c < K; c++) s -= A[i][c] * C[c]; C[i] = s / A[i][i]; }
  const at = (i, f) => { const g = 1 - f; return (g * g * g * C[i] + (3 * f * f * f - 6 * f * f + 4) * C[i + 1] + (3 * g * g * g - 6 * g * g + 4) * C[i + 2] + f * f * f * C[i + 3]) / 6; }, d0 = (C[2] - C[0]) / 2, d1 = (C[K - 1] - C[K - 3]) / 2;
  const val = t => { const u = (t - t0) / h; if (u <= 0) return at(0, 0) + d0 * u; if (u >= n) return at(n - 1, 1) + d1 * (u - n); const i = u | 0; return at(i, u - i); };      // за краями — продолжаем по прямой
  let k0 = NaN, v0 = 0; return t => t === k0 ? v0 : (k0 = t, v0 = val(t));      // наклон поверхности берут по соседним точкам, и четыре раза из шести t одно и то же
}
export const even = pts => [...pts, ...pts.filter(p => p[0] > 1e-6).map(([a, ...b]) => [-a, ...b])];      // кривая поперёк машины симметрична

// Пересечение и объединение тел со скруглённым ребром шириной k
export const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * h * k / 6; };
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * h * k / 6; };

// Поверхность f = 0: нормаль, притягивание точки, луч снаружи
export function surface(f) {
  const E = 0.0007, g = [0, 0, 0];
  const grad = (x, y, z) => { g[0] = f(x + E, y, z) - f(x - E, y, z); g[1] = f(x, y + E, z) - f(x, y - E, z); g[2] = f(x, y, z + E) - f(x, y, z - E); return g; };
  const normal = (x, y, z) => { const [a, b, c] = grad(x, y, z), l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };
  const slope = (x, y, z) => { const e = E, a = f(x + e, y - e, z - e), b = f(x - e, y + e, z - e), c = f(x - e, y - e, z + e), d = f(x + e, y + e, z + e), p = a - b - c + d, q = b - a - c + d, r = c - a - b + d, l = Math.hypot(p, q, r) || 1; return [p / l, q / l, r / l]; };      // то же вчетверо короче и чуть грубее: для проверок
  const pull = (x, y, z) => { for (let k = 0; k < 6; k++) { const v = f(x, y, z); if (Math.abs(v) < 4e-6) break; const [a, b, c] = grad(x, y, z), l = Math.hypot(a, b, c) || 1, s = clamp(v * 2 * E / l, -0.03, 0.03) / l; x -= s * a; y -= s * b; z -= s * c; } return [x, y, z]; };
  const ray = (o, d, max = 3) => { let t = 0; for (let k = 0; k < 400 && t < max; k++) { const v = f(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t); if (v < 2e-5) return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]; t += clamp(v * 0.55, 2e-5, 0.03); } return null; };
  return { f, normal, slope, pull, ray };
}

// ---- сетка ----
// v — точки по шесть чисел (место и нормаль), t — треугольники по три номера, r — к какому материалу относится треугольник
export const newMesh = () => ({ v: [], t: [], r: [] });
export const point = (m, p, n) => { m.v.push(p[0], p[1], p[2], n[0], n[1], n[2]); return m.v.length / 6 - 1; };

// Оболочка: станции вдоль машины, на каждой — лучи из середины. На носу и корме станции поворачиваются веером вокруг вертикальной оси
export function shell(S, zs, fan, N, core, floor) {
  const m = newMesh(), st = [...Array.from({ length: fan }, (_, i) => [zs[0], -(1 - i / fan) * Math.PI / 2]), ...zs.map(z => [z, 0]), ...Array.from({ length: fan }, (_, i) => [zs[zs.length - 1], (i + 1) / fan * Math.PI / 2])];
  for (const [z, a] of st) {
    let near = 0.04;                                         // луч ищем рядом с тем местом, где вышел предыдущий
    const cx = Math.abs(Math.abs(a) - Math.PI / 2) < 1e-6 ? 0 : Math.cos(a), cz = Math.sin(a), yc = core(z), at = (q, n = 14) => { const c = Math.cos(q), s = Math.sin(q), F = t => S.f(cx * c * t, yc + s * t, z + cz * c * t); let p = Math.max(0.04, near - 0.03); if (F(p) >= 0) p = 0.04; let t = p + 0.03; while (F(t) < 0 && t < 3) { p = t; t += 0.03; } for (let k = 0; k < n; k++) { const h = (p + t) / 2; if (F(h) < 0) p = h; else t = h; } near = t; return [cx * c * t, yc + s * t, z + cz * c * t]; };
    const side = at(-0.12), R = Math.hypot(side[0], side[2] - z), a0 = -Math.atan((yc - floor) / (R - 0.1)), K = 120, P = [], L = [0]; for (let k = 0; k <= K; k++) { P.push(at(lerp(a0, Math.PI / 2, k / K), 5)); if (k) L.push(L[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1], P[k][2] - P[k - 1][2])); }
    for (let j = 0, k = 0; j <= N; j++) { const s = L[K] * j / N; while (k < K - 1 && L[k + 1] < s) k++; const u = clamp((s - L[k]) / (L[k + 1] - L[k] || 1), 0, 1), q = lerp(a0, Math.PI / 2, (k + u) / K), p = j === N ? [0, at(Math.PI / 2)[1], z] : at(q); if (cx === 0) p[0] = 0; point(m, p, S.normal(...p)); }
  }
  const top = i => clamp(i, fan, st.length - 1 - fan) * (N + 1) + N;      // станции веера сходятся в одну точку на оси
  for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1, u = j === N - 1 ? top(i) : a + 1, w = j === N - 1 ? top(i + 1) : b + 1; m.t.push(a, u, b); if (u !== w) m.t.push(u, w, b); }
  m.r = new Array(m.t.length / 3).fill(0); return m;
}

// Делим рёбра, для которых want(a, b, длина) истинно. Решение принимает само ребро, поэтому соседние треугольники не расходятся и щелей нет.
// Узкая складка может спрятаться между двумя точками, поэтому смотрим и на нормаль в середине ребра
export function refine(S, m, want, passes, bend = 0.9975) {
  const mid = new Map(); for (let q = 0; q < passes; q++) {      // решение по ребру окончательное: в следующем проходе его не пересчитываем
    const { v } = m, n0 = v.length / 6, key = (a, b) => a < b ? a * 4194304 + b : b * 4194304 + a;
    const cut = (a, b) => { const k = key(a, b); let e = mid.get(k); if (e === undefined) { const i = a * 6, j = b * 6, l = Math.hypot(v[i] - v[j], v[i + 1] - v[j + 1], v[i + 2] - v[j + 2]); e = -1; let w = want(v, i, j, l); const x = (v[i] + v[j]) / 2, y = (v[i + 1] + v[j + 1]) / 2, z = (v[i + 2] + v[j + 2]) / 2; if (!w && l > 0.012) { const n = S.slope(x, y, z), a = v[i + 3] + v[j + 3], b = v[i + 4] + v[j + 4], c = v[i + 5] + v[j + 5]; w = (a * n[0] + b * n[1] + c * n[2]) / (Math.hypot(a, b, c) || 1) < bend; } if (w) { const p = S.pull(x, y, z), n = S.normal(...p); if (v[i] === 0 && v[j] === 0) p[0] = 0; e = point(m, p, n); } mid.set(k, e); } return e; };
    const t = [], r = [], add = (a, b, c, g) => { t.push(a, b, c); r.push(g); }, D = (a, b) => (v[a * 6] - v[b * 6]) ** 2 + (v[a * 6 + 1] - v[b * 6 + 1]) ** 2 + (v[a * 6 + 2] - v[b * 6 + 2]) ** 2;
    for (let i = 0; i < m.t.length; i += 3) {
      let a = m.t[i], b = m.t[i + 1], c = m.t[i + 2], g = m.r[i / 3], x = cut(a, b), y = cut(b, c), z = cut(c, a), k = (x >= 0) + (y >= 0) + (z >= 0); if (!k) { add(a, b, c, g); continue; }
      if (k === 3) { add(a, x, z, g); add(x, b, y, g); add(z, y, c, g); add(x, y, z, g); continue; }
      if (k === 1) { while (x < 0) [a, b, c, x, y, z] = [b, c, a, y, z, x]; add(a, x, c, g); add(x, b, c, g); continue; }
      while (z >= 0) [a, b, c, x, y, z] = [b, c, a, y, z, x]; add(x, b, y, g); if (D(a, y) < D(x, c)) { add(a, x, y, g); add(a, y, c, g); } else { add(a, x, c, g); add(x, y, c, g); }
    }
    m.t = t; m.r = r; if (v.length / 6 === n0) break;
  }
  return m;
}

// Два соседних треугольника — это четырёхугольник, и разрезать его можно по любой из двух диагоналей. Берём ту, на концах которой нормали похожи:
// рёбра сетки ложатся вдоль складок кузова, и край блика идёт ровно, а не зубчиками
export function align(m, passes = 3) {
  const { v, t, r } = m, dn = (a, b) => v[a * 6 + 3] * v[b * 6 + 3] + v[a * 6 + 4] * v[b * 6 + 4] + v[a * 6 + 5] * v[b * 6 + 5];
  const area = (a, b, c, n) => { const i = a * 6, j = b * 6, k = c * 6, x = v[j] - v[i], y = v[j + 1] - v[i + 1], z = v[j + 2] - v[i + 2], p = v[k] - v[i], q = v[k + 1] - v[i + 1], s = v[k + 2] - v[i + 2]; return (y * s - z * q) * v[n * 6 + 3] + (z * p - x * s) * v[n * 6 + 4] + (x * q - y * p) * v[n * 6 + 5]; };
  for (let q = 0; q < passes; q++) {
    const E = new Map(), busy = new Uint8Array(r.length); let n = 0;
    for (let i = 0; i < r.length; i++) for (let k = 0; k < 3 && !busy[i]; k++) {
      const a = t[i * 3 + k], b = t[i * 3 + (k + 1) % 3], id = a < b ? a * 4194304 + b : b * 4194304 + a, e = E.get(id); if (e === undefined) { E.set(id, i * 3 + k); continue; }
      const j = e / 3 | 0; if (busy[j] || r[j] !== r[i]) continue; const c = t[i * 3 + (k + 2) % 3], d = t[j * 3 + (e % 3 + 2) % 3]; if (c === d || dn(c, d) < dn(a, b) + 1e-4) continue;
      const A = area(a, d, c, a), B = area(d, b, c, b), S = area(a, b, c, a) + area(b, a, d, b); if (A < S * 0.12 || B < S * 0.12 || A + B > S * 1.04) continue;      // вогнутый четырёхугольник и иголки не трогаем
      t[i * 3] = a; t[i * 3 + 1] = d; t[i * 3 + 2] = c; t[j * 3] = d; t[j * 3 + 1] = b; t[j * 3 + 2] = c; busy[i] = busy[j] = 1; n++;
    }
    if (n < 50) break;
  }
  return m;
}

// Разрез по линии d = 0, где d(x, y, z, nx, ny, nz) — расстояние до контура. Треугольники с d < 0 из областей from получают номер to
export function carve(S, m, d, from, to) {
  const { v } = m, dist = new Float64Array(v.length / 6).fill(NaN), D = i => Number.isNaN(dist[i]) ? dist[i] = d(v[i * 6], v[i * 6 + 1], v[i * 6 + 2], v[i * 6 + 3], v[i * 6 + 4], v[i * 6 + 5]) : dist[i], mid = new Map(), t = [], r = [], add = (a, b, c, g) => { if (a !== b && b !== c && c !== a) { t.push(a, b, c); r.push(g); } };
  const cross = (a, b) => {
    const k = a < b ? a * 4194304 + b : b * 4194304 + a; let e = mid.get(k); if (e !== undefined) return e; const da = D(a), db = D(b), s = da / (da - db); if (s < 0.02) e = a; else if (s > 0.98) e = b;
    else { const i = a * 6, j = b * 6, z0 = v[i] === 0 && v[j] === 0; let lo = 0, hi = 1, u = s, p; for (let q = 0; q < 5; q++) { p = S.pull(lerp(v[i], v[j], u), lerp(v[i + 1], v[j + 1], u), lerp(v[i + 2], v[j + 2], u)); if (z0) p[0] = 0; const w = d(p[0], p[1], p[2], lerp(v[i + 3], v[j + 3], u), lerp(v[i + 4], v[j + 4], u), lerp(v[i + 5], v[j + 5], u)); if (Math.abs(w) < 2e-5) break; if (w * da > 0) lo = u; else hi = u; const g = u - w / (db - da); u = g > lo && g < hi ? g : (lo + hi) / 2; } e = point(m, p, S.normal(...p)); }
    mid.set(k, e); return e;
  };
  for (let i = 0; i < m.t.length; i += 3) {
    let a = m.t[i], b = m.t[i + 1], c = m.t[i + 2], g = m.r[i / 3]; if (!from.includes(g)) { add(a, b, c, g); continue; }
    let A = D(a) < 0, B = D(b) < 0, C = D(c) < 0; if (A === B && B === C) { add(a, b, c, A ? to : g); continue; }
    while (A === B || A === C) [a, b, c, A, B, C] = [b, c, a, B, C, A]; const x = cross(a, b), y = cross(a, c), q = A ? to : g, o = A ? g : to; add(a, x, y, q); add(x, b, c, o); add(x, c, y, o);
  }
  m.t = t; m.r = r; return m;
}

// ---- контуры ----
// Плавная линия через точки. Третье число у точки — радиус «остроты»: 0 — излом, иначе гладко
export function smooth(pts, closed, step = 0.01) {
  const n = pts.length, out = [], at = i => closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p1 = at(i), p2 = at(i + 1), hard = p => p[2] === 0, p0 = hard(p1) || !closed && i === 0 ? p1.map((c, k) => 2 * c - p2[k]) : at(i - 1), p3 = hard(p2) || !closed && i === n - 2 ? p2.map((c, k) => 2 * c - p1[k]) : at(i + 2);
    const L = (a, b) => Math.max(1e-6, Math.hypot(a[0] - b[0], a[1] - b[1]) ** 0.5), t0 = 0, t1 = L(p0, p1), t2 = t1 + L(p1, p2), t3 = t2 + L(p2, p3), k = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let q = 0; q < k; q++) { const t = lerp(t1, t2, q / k), c = [0, 1].map(j => { const m = (a, b, x, y) => (y - t) / (y - x) * a + (t - x) / (y - x) * b, A1 = m(p0[j], p1[j], t0, t1), A2 = m(p1[j], p2[j], t1, t2), A3 = m(p2[j], p3[j], t2, t3), B1 = m(A1, A2, t0, t2), B2 = m(A2, A3, t1, t3); return m(B1, B2, t1, t2); }); out.push(c); }
  }
  if (!closed) out.push(pts[n - 1].slice(0, 2)); return out;
}
// Расстояние до замкнутого контура со знаком: внутри минус
export function inside(L, M = 0.06) {
  const n = L.length, xs = L.map(p => p[0]), ys = L.map(p => p[1]), x0 = Math.min(...xs) - M, x1 = Math.max(...xs) + M, y0 = Math.min(...ys) - M, y1 = Math.max(...ys) + M;
  const far = new Map(), H = 0.03, near = (x, y) => { let d = 1, c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const ax = xs[j], ay = ys[j], bx = xs[i] - ax, by = ys[i] - ay, px = x - ax, py = y - ay, t = clamp((px * bx + py * by) / (bx * bx + by * by || 1), 0, 1), q = (px - t * bx) ** 2 + (py - t * by) ** 2; if (q < d) d = q; if (ys[i] > y !== ay > y && x < bx * (y - ay) / by + ax) c = !c; } return c ? -Math.sqrt(d) : Math.sqrt(d); };
  // вдали от линии важен только знак: там хватает одного ответа на клетку 3 см
  return (x, y) => { if (x < x0 || x > x1 || y < y0 || y > y1) return M; const i = Math.round(x / H), j = Math.round(y / H), k = i * 4096 + j; let d = far.get(k); if (d === undefined) far.set(k, d = near(i * H, j * H)); return Math.abs(d) > M + 0.015 ? d : near(x, y); };
}
// Линия без лишних точек: на прямых участках хватает редких, на изгибах остаются все
export function thin(l, tol = 0.0004, far = 0.09) {
  const out = [l[0]], D = (p, a, b) => { const u = [0, 1, 2].map(k => b[k] - a[k]), w = [0, 1, 2].map(k => p[k] - a[k]), t = clamp((u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (u[0] ** 2 + u[1] ** 2 + u[2] ** 2 || 1), 0, 1); return Math.hypot(w[0] - u[0] * t, w[1] - u[1] * t, w[2] - u[2] * t); };
  for (let i = 0; i < l.length - 1;) { let j = i + 1; while (j + 1 < l.length) { const a = l[i].p, b = l[j + 1].p; if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > far) break; let ok = true; for (let k = i + 1; ok && k <= j; k++) ok = D(l[k].p, a, b) < tol; if (!ok) break; j++; } out.push(l[j]); i = j; }
  return out;
}

// ---- детали ----
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len = a => Math.hypot(...a) || 1, unit = a => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; }, X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vec = { sub, len, unit, cross: X, dot, add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k] };
// Поверхность по рядам точек. face — куда она смотрит: вектор, 'in' — к середине, без него — наружу; ref — [номер ряда, нормали]: сверить сторону только по нему.
// closed — ряд замкнут; развёртка в метрах
export function rows(R, { closed, face, ref } = {}) {
  const n = R[0].length, m = R.length, P = [], U = [], I = [], w = closed ? n : n - 1; let v = 0;
  R.forEach((r, j) => { if (j) v += len(sub(r[n >> 1], R[j - 1][n >> 1])); let u = 0; r.forEach((p, i) => { if (i) u += len(sub(p, r[i - 1])); P.push(...p); U.push(u, v); }); });
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < w; i++) { const a = j * n + i, b = j * n + (i + 1) % n, c = a + n, d = b + n; I.push(a, b, c, b, d, c); }
  let s = 0; const c = [0, 1, 2].map(k => P.reduce((q, x, i) => i % 3 === k ? q + x : q, 0) / (P.length / 3)); for (let k = 0; k < I.length; k += 3) { const [a, b, d] = [0, 1, 2].map(q => P.slice(I[k + q] * 3, I[k + q] * 3 + 3)), nn = X(sub(b, a), sub(d, a)); if (ref) { const q = I[k]; if ((q / n | 0) !== ref[0]) continue; s += dot(nn, ref[1][q % n]); } else s += face === 'in' ? -dot(nn, sub(a, c)) : dot(nn, face || sub(a, c)); }
  if (s < 0) for (let k = 0; k < I.length; k += 3) [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]]; return geo(P, null, U, I);
}
export const ringAt = (line, b, n) => { const g = sweep(line, [[b, n], [b, n - 1e-4]], { closed: true }).attributes.position; return Array.from({ length: line.length }, (_, i) => [g.getX(i), g.getY(i), g.getZ(i)]); };      // контур, сдвинутый на b внутрь и на n наружу
// Профиль вдоль линии на кузове. Точка профиля — [b, n]: b — внутрь контура по поверхности, n — наружу от неё
export function sweep(line, prof, { closed, face, inward = 1 } = {}) {
  const n = line.length, at = i => closed ? line[(i + n) % n] : line[clamp(i, 0, n - 1)], F = line.map((q, i) => ({ p: q.p, n: q.n, b: unit(X(q.n, unit(sub(at(i + 1).p, at(i - 1).p)))), k: q.k ?? 1 })), mid = [0, 1, 2].map(c => line.reduce((s, q) => s + q.p[c], 0) / n);
  if ((closed ? F.reduce((s, q) => s + dot(q.b, sub(mid, q.p)), 0) : inward) < 0) for (const q of F) q.b = q.b.map(x => -x);      // b должно смотреть внутрь контура, в какую бы сторону его ни обходили
  let j = 0; for (let i = 1; i < prof.length - 1; i++) if (Math.abs(prof[i + 1][0] - prof[i][0]) > Math.abs(prof[j + 1][0] - prof[j][0])) j = i;      // самый пологий участок профиля смотрит наружу
  return rows(prof.map(([b, h]) => F.map(q => q.p.map((x, c) => x + (q.b[c] * b + q.n[c] * h) * q.k))), { closed, face, ref: face ? null : [j, F.map(q => q.n)] });
}
// Плоская заглушка по контуру (дно ниши): точки уже в пространстве, развёртка в метрах по осям вида
export function patch(pts, V, face) {
  const c = pts.map(p => new THREE.Vector2(...V.uv(...p))), I = THREE.ShapeUtils.triangulateShape(c, []).flat(), [a, b, d] = I.slice(0, 3).map(i => pts[i]), P = pts.flat(), U = c.flatMap(q => [q.x, q.y]);
  if (dot(X(sub(b, a), sub(d, a)), face || V.w) < 0) for (let k = 0; k < I.length; k += 3) [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]]; return geo(P, null, U, I);
}
export function mirrored(g) { const q = g.clone(), p = q.attributes.position, n = q.attributes.normal, I = q.index.array.slice(); for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); n.setX(i, -n.getX(i)); } for (let k = 0; k < I.length; k += 3) [I[k + 1], I[k + 2]] = [I[k + 2], I[k + 1]]; q.setIndex([...I]); return q; }

// ---- выгрузка ----
// Область сетки → геометрия three. mirror добавляет правую половину машины; put(p, n) сдвигает точку; chart(n) выбирает кусок развёртки, uv(кусок, x, y, z) — место на нём
export function geometry(m, want, { mirror = true, put, chart, uv, flip } = {}) {
  const map = new Map(), P = [], Q = [], U = [], I = [], { v } = m, f = flip ? -1 : 1;
  const add = (i, s, c) => {
    const x0 = v[i * 6] === 0, k = i * 8 + c * 2 + (s < 0 && !x0 ? 1 : 0); let e = map.get(k); if (e !== undefined) return e; const p = [v[i * 6], v[i * 6 + 1], v[i * 6 + 2]], n = [v[i * 6 + 3], v[i * 6 + 4], v[i * 6 + 5]], t = uv ? uv(c, ...p) : [p[2], p[0] * s]; if (put) put(p, n); if (x0) p[0] = 0;
    e = P.length / 3; map.set(k, e); P.push(p[0] * s, p[1], p[2]); Q.push(n[0] * s * f, n[1] * f, n[2] * f); U.push(...t); return e;
  };
  for (let i = 0; i < m.t.length; i += 3) if (want(m.r[i / 3], i)) {
    const [a, b, c] = [m.t[i], m.t[i + 1], m.t[i + 2]], q = chart ? chart([3, 4, 5].map(k => v[a * 6 + k] + v[b * 6 + k] + v[c * 6 + k])) : 0;
    for (const s of mirror ? [1, -1] : [1]) { const A = add(a, s, q), B = add(b, s, q), C = add(c, s, q); s * f > 0 ? I.push(A, B, C) : I.push(A, C, B); }
  }
  return geo(P, Q, U, I);
}
export function geo(P, Q, U, I) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); if (Q?.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); if (!Q?.length) g.computeVertexNormals(); return g; }
