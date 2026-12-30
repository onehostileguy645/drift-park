// skin.js — раскраска машины как данные: цвет, отделка, декали и мазки кисти по порядку, нижние — первыми. Здесь её проверяют,
// записывают в файл и сжимают для сети. Рисует её wrap.js. Точки заданы на самом кузове в метрах, без тюнинга, поэтому рисунок
// остаётся на месте и у широкой, и у длинной машины
import { DECALS } from './decals.js';

export const FINISH = [['Глянец'], ['Металлик'], ['Матовая'], ['Хром'], ['Хамелеон']], FONTS = ['Прямой', 'Плакат', 'От руки', 'Книжный'];
export const LIMIT = { items: 400, points: 14000, text: 20, texts: 8, bytes: 220000 };       // сколько мазков и декалей, точек во всех мазках, букв в надписи, надписей, байт в файле
export const UNIT = 2000, UP = -32768;                       // точки мазка — целые по полмиллиметра; UP вместо x — кисть здесь отрывали от кузова
export const clean = () => ({ color: null, shade: 0x2a6bff, finish: 0, roof: 0, items: [] });      // color: null — один из семи обычных цветов
export const blank = s => s.color === null && !s.finish && !s.roof && !s.items.length;
export const isStroke = q => q.b !== undefined;
export const room = items => { let n = 0; for (const q of items) if (q.b !== undefined) n += q.k.length / 3; return n / LIMIT.points; };      // какая доля краски уже потрачена

// ---------------- проверка: файл мог прислать кто угодно ----------------
const num = (v, a, b, or) => Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : or, hex = v => '#' + (v & 0xffffff).toString(16).padStart(6, '0'), own = new Map(DECALS.map(d => [d.id, d]));
export const colorOf = (v, or = null) => Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? parseInt(v.slice(1), 16) : or;
const vec = (l, m, or) => Array.isArray(l) && l.length === 3 && l.every(Number.isFinite) ? l.map(v => num(v, -m, m, 0)) : or;
export const words = s => typeof s === 'string' ? [...s.replace(/[\p{C}\p{Z}]+/gu, ' ').trim()].slice(0, LIMIT.text).join('').trim() : '';
function decal(q) {
  const D = own.get(q.d), p = vec(q.p, 3), n = vec(q.n, 1); if (!D || !p || !n) return null; const l = Math.hypot(...n), t = D.text ? words(q.t) : undefined; if (l < 0.5 || D.text && !t) return null;
  return { d: D.id, p, n: n.map(v => v / l), a: num(q.a, -7, 7, 0), s: num(q.s, 0.03, 2, 0.3), w: num(q.w, 0.2, 5, 1), c: [colorOf(q.c?.[0], 0xffffff), colorOf(q.c?.[1], 0x111111)], m: q.m ? 1 : 0, ...(D.text && { t, f: num(Math.round(q.f), 0, FONTS.length - 1, 0) }) };
}
function stroke(q, left) {
  const k = q.k instanceof Int16Array ? q.k : typeof q.k === 'string' ? unzig(q.k) : null; if (!k || k.length < 3 || k.length % 3 || k.length / 3 > left) return null;
  return { b: num(Math.round(q.b), 0, 2, 0), c: colorOf(q.c, 0xffffff), r: num(q.r, 0.002, 0.2, 0.02), m: q.m ? 1 : 0, k };
}
export function tidySkin(o) {
  const s = clean(); if (!o || typeof o !== 'object') return s; let left = LIMIT.points, texts = LIMIT.texts;
  Object.assign(s, { color: colorOf(o.color), shade: colorOf(o.shade, s.shade), finish: num(Math.round(o.finish), 0, FINISH.length - 1, 0), roof: o.roof ? 1 : 0 });
  for (const q of Array.isArray(o.items) ? o.items.slice(0, LIMIT.items) : []) { if (!q || typeof q !== 'object') continue; const v = q.b !== undefined ? stroke(q, left) : decal(q); if (!v || v.t && !texts--) continue; if (v.k) left -= v.k.length / 3; s.items.push(v); } return s;
}

// ---------------- точки мазка ↔ строка: разность с прошлой точкой, малые числа занимают один байт ----------------
const B64 = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); }, bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function zig(k) { const out = [], last = [0, 0, 0]; for (let i = 0; i < k.length; i++) { const d = k[i] - last[i % 3]; last[i % 3] = k[i]; let v = (d << 1 ^ d >> 31) >>> 0; while (v > 127) { out.push(v & 127 | 128); v >>>= 7; } out.push(v); } return B64(Uint8Array.from(out)); }
function unzig(s) {
  let b; try { b = bytes(s); } catch { return null; } const out = [], last = [0, 0, 0]; if (b.length > LIMIT.points * 9) return null;
  for (let i = 0; i < b.length;) { let v = 0, sh = 0, c; do { c = b[i++]; if (c === undefined || sh > 21) return null; v |= (c & 127) << sh; sh += 7; } while (c & 128); const j = out.length % 3; last[j] += v >>> 1 ^ -(v & 1); if (last[j] < -32768 || last[j] > 32767) return null; out.push(last[j]); } return Int16Array.from(out);
}

// ---------------- запись: файл — обычный JSON, по сети он же, но сжатый ----------------
const short = (v, n) => +v.toFixed(n);
export const toJSON = s => ({ color: s.color === null ? null : hex(s.color), shade: hex(s.shade), finish: s.finish, roof: s.roof, items: s.items.map(q => q.k ? { b: q.b, c: hex(q.c), r: short(q.r, 4), m: q.m, k: zig(q.k) } : { d: q.d, p: q.p.map(v => short(v, 4)), n: q.n.map(v => short(v, 4)), a: short(q.a, 4), s: short(q.s, 4), w: short(q.w, 3), c: q.c.map(hex), m: q.m, ...(q.t !== undefined && { t: q.t, f: q.f }) }) });
async function pump(data, stream, max) {
  const r = new Blob([data]).stream().pipeThrough(stream).getReader(), l = []; let n = 0; for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > max) { r.cancel(); throw new Error('Скин слишком большой'); } l.push(value); }
  const out = new Uint8Array(n); let i = 0; for (const c of l) { out.set(c, i); i += c.length; } return out;
}
export const squeeze = async s => B64(await pump(new TextEncoder().encode(JSON.stringify(toJSON(s))), new CompressionStream('deflate-raw'), LIMIT.bytes));
export const unsqueeze = async t => tidySkin(JSON.parse(new TextDecoder().decode(await pump(bytes(t), new DecompressionStream('deflate-raw'), LIMIT.bytes * 2))));

// ---------------- мазок из точек, снятых с кузова ----------------
// Лишние точки убираем: оставляем только те, без которых линия отошла бы от кузова больше чем на tol. l — [[x, y, z] | null, …], null — отрыв кисти
export function strokePoints(l, tol = 0.0012) {
  const out = []; let run = [];
  const thin = (a, b, keep) => { const p = run[a], d = run[b].map((v, i) => v - p[i]), L = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; let far = 0, at = -1; for (let i = a + 1; i < b; i++) { const q = run[i].map((v, c) => v - p[c]), t = L ? Math.min(1, Math.max(0, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / L)) : 0, e = Math.hypot(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t); if (e > far) { far = e; at = i; } } if (far > tol) { thin(a, at, keep); keep.push(at); thin(at, b, keep); } };
  const end = () => { if (!run.length) return; if (out.length) out.push(UP, 0, 0); const keep = [0]; if (run.length > 1) { thin(0, run.length - 1, keep); keep.push(run.length - 1); } for (const i of keep) out.push(...run[i].map(v => Math.round(v * UNIT))); run = []; };
  for (const p of l) if (p) run.push(p); else end(); end(); return Int16Array.from(out);
}
