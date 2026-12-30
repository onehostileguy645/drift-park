// plan.js — план города. Всё выводится из одной функции: расстояния до края дороги (минус — на асфальте,
// плюс — на тротуаре). Линия уровня 0 — бордюр, 4,6 м — фасады, 0,75 м — фонари.
// В середине старый город, вокруг него районы: аэродром, лес с тоннелем, автодром, набережная, порт и высотки
import * as THREE from 'three';
import { clamp, rng, sstep } from './util.js';

export const HALF = 448, GN = HALF * 2 + 1;              // карта 896×896 м, сетка расстояний с шагом 1 м
export const CURB = 0.15, WALK = 4.6, GROUND_H = 4.2, FLOOR_H = 3.2, DEPTH = 13;
export const ISLAND = 11, PLAZA = 27;                    // круговое движение в центре
export const LOT = { x: 45, z: 45, w: 27, d: 26 };       // большая парковка — площадка для заноса
export const PARK = { x: -47, z: -45, r: 46 };
export const APRON = { x: -10, z: -306, w: 120, d: 34 }, PORT = { x: 330, z: 248, w: 86, d: 76 };       // стоянка самолётов и причал
export const TUNNEL = { x: -408, z0: -165, z1: -55, w: 11.2, h: 6.2 }, HILL = { x: -407, z: -110, rx: 45, rz: 74, h: 11 };      // тоннель сквозь холм: ось, концы, полуширина и высота в свету
export const WHEEL = { x: 20, z: 380, r: 27, y: 32 }, TOWER = { x: -300, z: -140 };                     // колесо обозрения на пирсе и телебашня в лесу
const RING = { h: 168, r: 62, hw: 9.5 };

const loop = pts => { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], 0, p[1])), true, 'centripetal'); c.arcLengthDivisions = 900; return c.getSpacedPoints(Math.ceil(c.getLength() / 4)).map(p => [p.x, p.z]); };
const curve = pts => { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal'); c.arcLengthDivisions = 600; return c.getSpacedPoints(Math.ceil(c.getLength() / 5)).map(p => [p.x, p.z]); };
function ringPts() {
  const c = RING.h - RING.r, out = [];
  for (const [x, z, q] of [[c, c, 0], [-c, c, 1], [-c, -c, 2], [c, -c, 3]]) for (let i = 0; i <= 16; i++) { const a = (q + i / 16) * Math.PI / 2; out.push([x + Math.cos(a) * RING.r, z + Math.sin(a) * RING.r]); }
  out.push(out[0]); return out;
}
// hw — полуширина, four — две полосы в каждую сторону, park — стоянка вдоль бордюра, kind — не улица: air — взлётная полоса, pass — серпантин, track — гоночная трасса
export const ROADS = [
  { id: 'ring', pts: ringPts(), hw: RING.hw, four: true },
  { id: 'prospekt', pts: curve([[-157, 21], [-120, 20], [-70, 6], [-30, 0], [0, 0], [30, 0], [70, -6], [120, -22], [157, -25]]), hw: 10, four: true, trees: true },
  { id: 'avenue', pts: curve([[-15, -157], [-12, -110], [-2, -50], [0, 0], [2, 50], [12, 110], [17, 157]]), hw: 9, four: true, trees: true },
  { id: 'west', pts: [[-88, -157], [-88, 157]], hw: 7.6, park: true },
  { id: 'east', pts: [[88, -157], [88, 157]], hw: 7.6, park: true },
  { id: 'north', pts: curve([[-157, -93], [-88, -88], [0, -94], [88, -84], [157, -89]]), hw: 7.6, park: true },
  { id: 'south', pts: curve([[-157, 88], [-88, 88], [0, 92], [88, 88], [157, 91]]), hw: 7.6, park: true },
  { id: 'gate1', pts: [[45, 60], [45, 90]], hw: 4.6, gate: true },
  { id: 'gate2', pts: [[62, 45], [88, 45]], hw: 4.6, gate: true },
  // ---- за кольцом: внешний круг из полосы аэродрома, двух шоссе и набережной ----
  { id: 'runway', pts: [[-400, -352], [400, -352]], hw: 18, kind: 'air' },
  { id: 'hwE', pts: curve([[352, -352], [378, -300], [356, -205], [342, -110], [348, 0], [338, 90], [330, 180]]), hw: 9.5, four: true, trees: true },
  { id: 'hwW', pts: curve([[-392, 268], [-406, 200], [-402, 70], [-408, -20], [-408, -50], [-408, -110], [-408, -170], [-408, -200], [-386, -300], [-352, -352]]), hw: 9.5, four: true },
  { id: 'quay', pts: curve([[-392, 268], [-330, 300], [-215, 318], [-90, 324], [20, 324], [130, 320], [210, 300], [262, 262]]), hw: 10, four: true, trees: true },
  // ---- от кольца к внешнему кругу ----
  { id: 'prW', pts: curve([[-168, 21.8], [-215, 26], [-300, 8], [-404, -10]]), hw: 9, four: true, trees: true },
  { id: 'prE', pts: curve([[168, -25.5], [230, -32], [290, -22], [346, -4]]), hw: 10, four: true, trees: true },
  { id: 'avN', pts: curve([[-15.5, -168], [-22, -215], [-14, -260], [-10, -300]]), hw: 9, four: true, trees: true },
  { id: 'avS', pts: curve([[17.5, 168], [24, 215], [18, 270], [20, 324]]), hw: 9, four: true, trees: true },
  { id: 'e0', pts: curve([[150, -150], [205, -196], [280, -206], [356, -205]]), hw: 7.6, park: true },
  { id: 'e1', pts: curve([[168, -100], [255, -118], [343, -110]]), hw: 7.6, park: true },
  { id: 'e2', pts: curve([[168, 78], [250, 86], [338, 90]]), hw: 7.6, park: true },
  { id: 's0', pts: curve([[-150, 150], [-180, 205], [-188, 262], [-190, 320]]), hw: 7.6, park: true },
  { id: 's1', pts: curve([[-88, 168], [-94, 225], [-84, 275], [-88, 324]]), hw: 7.6, park: true },
  { id: 's2', pts: curve([[88, 168], [98, 225], [110, 275], [118, 321]]), hw: 7.6, park: true },
  { id: 's3', pts: curve([[150, 150], [195, 190], [225, 215], [255, 232]]), hw: 7.6, park: true },
  // ---- для заноса: лесной серпантин и автодром ----
  { id: 'pass', pts: curve([[-292, 9.5], [-300, -28], [-348, -50], [-352, -88], [-285, -104], [-246, -134], [-262, -170], [-330, -180], [-352, -210], [-318, -242], [-262, -248], [-244, -282], [-262, -320], [-268, -352]]), hw: 6.2, kind: 'pass' },
  { id: 'track', pts: loop([[-228, 80], [-228, 150], [-232, 212], [-258, 246], [-294, 238], [-302, 204], [-280, 172], [-280, 138], [-310, 120], [-334, 146], [-330, 196], [-342, 230], [-364, 218], [-368, 165], [-362, 100], [-336, 62], [-296, 70], [-266, 52], [-240, 54]]), hw: 7, kind: 'track' },
  { id: 'gate3', pts: [[-256, 18], [-254, 54]], hw: 5, gate: true },
];

for (const r of ROADS) { const X = r.pts.map(p => p[0]), Z = r.pts.map(p => p[1]); r.box = [Math.min(...X), Math.min(...Z), Math.max(...X), Math.max(...Z)]; }

export function roadDist(r, x, z) {
  const [x0, z0, x1, z1] = r.box, out = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); if (out > 60) return out - r.hw;      // далеко: точность не нужна
  if (r.id === 'ring') { const c = RING.h - RING.r, a = Math.abs(x) - c, b = Math.abs(z) - c; return Math.abs(Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - RING.r) - r.hw; }
  let m = 1e9; for (let i = 0, P = r.pts; i < P.length - 1; i++) m = Math.min(m, segD2(P[i], P[i + 1], x, z)); return Math.sqrt(m) - r.hw;
}
function segD2(a, b, x, z) { const bx = b[0] - a[0], bz = b[1] - a[1], t = clamp(((x - a[0]) * bx + (z - a[1]) * bz) / (bx * bx + bz * bz), 0, 1), dx = x - a[0] - bx * t, dz = z - a[1] - bz * t; return dx * dx + dz * dz; }
const slab = (o, r) => (x, z) => { const a = Math.abs(x - o.x) - o.w + r, b = Math.abs(z - o.z) - o.d + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };      // площадка со скруглёнными углами
export const AREAS = [{ o: LOT, k: 3, f: slab(LOT, 4) }, { o: APRON, k: 14, f: slab(APRON, 10) }, { o: PORT, k: 11, f: slab(PORT, 10) }];
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };   // плавное объединение: углы кварталов сами скругляются

// Поле расстояний до края асфальта. Дорогу обходим только в полосе вокруг её отрезков: дальше FAR метров точность не нужна
const GRID = new Float32Array(GN * GN).fill(1e9), FAR = 46;
{
  const T = new Float32Array(GN * GN).fill(1e9), lo = v => Math.max(0, Math.floor(v + HALF)), hi = v => Math.min(GN - 1, Math.ceil(v + HALF));
  const each = (x0, z0, x1, z1, fn) => { for (let j = lo(z0), J = hi(z1); j <= J; j++) for (let i = lo(x0), I = hi(x1), p = j * GN + i; i <= I; i++, p++) fn(p, i - HALF, j - HALF); };
  const join = (x0, z0, x1, z1, k, f) => each(x0, z0, x1, z1, (p, x, z) => { const d = f(p, x, z); if (d < FAR) GRID[p] = smin(GRID[p], d, k); });
  for (const r of ROADS) {
    const w = r.hw + FAR, [x0, z0, x1, z1] = r.box, B = [x0 - w, z0 - w, x1 + w, z1 + w]; if (r.id === 'ring') { join(...B, 11, (p, x, z) => roadDist(r, x, z)); continue; }
    for (let i = 0, P = r.pts; i < P.length - 1; i++) { const a = P[i], b = P[i + 1]; each(Math.min(a[0], b[0]) - w, Math.min(a[1], b[1]) - w, Math.max(a[0], b[0]) + w, Math.max(a[1], b[1]) + w, (p, x, z) => { const d = segD2(a, b, x, z); if (d < T[p]) T[p] = d; }); }
    join(...B, r.gate ? 4 : 11, p => { const d = Math.sqrt(T[p]) - r.hw; T[p] = 1e9; return d; });
  }
  const c = PLAZA + FAR; join(-c, -c, c, c, 11, (p, x, z) => Math.hypot(x, z) - PLAZA); for (const { o, k, f } of AREAS) join(o.x - o.w - FAR, o.z - o.d - FAR, o.x + o.w + FAR, o.z + o.d + FAR, k, (p, x, z) => f(x, z));
  each(-ISLAND, -ISLAND, ISLAND, ISLAND, (p, x, z) => { GRID[p] = Math.max(GRID[p], ISLAND - Math.hypot(x, z)); }); for (let p = 0; p < GRID.length; p++) if (GRID[p] > FAR) GRID[p] = FAR;
}
export function roadD(x, z) {
  const u = clamp(x + HALF, 0, GN - 1.001), v = clamp(z + HALF, 0, GN - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, p = j * GN + i;
  return (GRID[p] * (1 - f) + GRID[p + 1] * f) * (1 - g) + (GRID[p + GN] * (1 - f) + GRID[p + GN + 1] * f) * g;
}
// Берег: южнее этой ломаной вода. Прямоугольный выступ — пирс с колесом обозрения
export const COAST = [[-448, 302], [-400, 306], [-330, 325], [-215, 342], [-90, 348], [-12, 348], [-12, 406], [52, 406], [52, 348], [130, 344], [205, 333], [236, 331], [448, 331]];
const SHORE = Float32Array.from({ length: GN }, (_, i) => { const x = i - HALF; let z = 0; for (let k = 0; k < COAST.length - 1; k++) { const [ax, az] = COAST[k], [bx, bz] = COAST[k + 1]; if (bx > ax && x >= ax && x <= bx) z = Math.max(z, az + (bz - az) * (x - ax) / (bx - ax)); } return z; });
export const shore = x => SHORE[clamp(Math.round(x + HALF), 0, GN - 1)];
// Район. От него зависят дома, земля и ограды: air — аэродром, wood — лес, arena — автодром, port, neon — высотки, sea — дома у моря, pier — полоса у воды, old — старый город
export function zone(x, z) {
  if (z < -262) return 'air'; if (x < -197) return z < 5 ? 'wood' : 'arena'; if (x > 200 && z > 134) return 'port'; if (z > Math.min(331, shore(x) - 31)) return 'pier'; return x > 186 ? 'neon' : z > 186 ? 'sea' : 'old';
}
export const housed = (x, z) => { const q = zone(x, z); return q === 'old' || q === 'sea' || q === 'neon'; };
// За городом бордюр почти вровень с землёй: вылет на траву не должен подбрасывать машину
export const green = (x, z) => Math.max(sstep(-250, -276, z), sstep(-192, -212, x));
export const curbH = (x, z) => CURB - 0.115 * green(x, z);
// направление от дороги вглубь квартала
export function inward(x, z, e = 1) { const a = roadD(x + e, z) - roadD(x - e, z), b = roadD(x, z + e) - roadD(x, z - e), l = Math.hypot(a, b) || 1; return [a / l, b / l]; }
// высота под колесом; край бордюра сглажен, как его «обнимает» шина
export const groundY = (x, z) => z > 300 && z > shore(x) + 0.4 ? -9 : curbH(x, z) * sstep(-0.16, 0.14, roadD(x, z));      // за парапетом — море

// Контуры поля на заданном уровне (marching squares), замкнутые и ориентированные слева направо, если смотреть с дороги
export function contours(level, tol, F = GRID) {
  const next = new Map(), E = (i, j, vert) => (j * GN + i) * 2 + vert;
  for (let j = 0; j < GN - 1; j++) for (let i = 0, p = j * GN; i < GN - 1; i++, p++) {
    const a = F[p] > level, b = F[p + 1] > level, c = F[p + GN + 1] > level, d = F[p + GN] > level; if (a === b && b === c && c === d) continue;      // почти все клетки целиком по одну сторону
    const v = [a, b, c, d], ed = [E(i, j, 0), E(i + 1, j, 1), E(i, j + 1, 0), E(i, j, 1)];
    for (let k = 0; k < 4; k++) if (v[k] && !v[(k + 1) & 3]) { let m = (k + 1) & 3; while (v[m] || !v[(m + 1) & 3]) m = (m + 1) & 3; next.set(ed[k], ed[m]); }
  }
  const pt = e => { const p = e >> 1, i = p % GN, j = p / GN | 0, a = F[p] - level, b = (e & 1 ? F[p + GN] : F[p + 1]) - level, t = a / (a - b); return e & 1 ? [i - HALF, j + t - HALF] : [i + t - HALF, j - HALF]; };
  const loops = [];
  while (next.size) {
    const start = next.keys().next().value, l = []; let e = start;
    while (next.has(e)) { l.push(pt(e)); const q = next.get(e); next.delete(e); e = q; }
    if (e === start && l.length >= 8) loops.push(simplify(l.reverse(), tol));
  }
  return loops;
}
// Своё поле на той же сетке: по нему контуры дают границы лугов и леса
export const field = f => { const F = new Float32Array(GN * GN); for (let j = 0, p = 0; j < GN; j++) for (let i = 0; i < GN; i++, p++) F[p] = i && j && i < GN - 1 && j < GN - 1 ? f(i - HALF, j - HALF, GRID[p]) : -1; return F; };
function simplify(l, tol) {                                // Дуглас — Пекер для замкнутой ломаной
  const dp = (a, b, out) => {
    let far = -1, m = tol; const [ax, az] = l[a], [bx, bz] = l[b % l.length], L = Math.hypot(bx - ax, bz - az) || 1e-6;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((l[i][0] - ax) * (bz - az) - (l[i][1] - az) * (bx - ax)) / L; if (d > m) { m = d; far = i; } }
    if (far > 0) { dp(a, far, out); dp(far, b, out); } else out.push(l[a]);
  };
  let k = 0, m = 0; for (let i = 0; i < l.length; i++) { const d = Math.hypot(l[i][0] - l[0][0], l[i][1] - l[0][1]); if (d > m) { m = d; k = i; } }
  const out = []; dp(0, k, out); dp(k, l.length, out); return out;
}
export const area = l => l.reduce((s, a, i) => { const b = l[(i + 1) % l.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
export const perimeter = l => l.reduce((s, a, i) => { const b = l[(i + 1) % l.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);
export const isOuter = l => area(l) > 0;                   // контур, за которым — внешний квартал вокруг города

export const CURBS = contours(0, 0.02);
const inPark = (x, z) => Math.hypot(x - PARK.x, z - PARK.z) < PARK.r;

// ---------------- дома ----------------
// Линию фасадов режем на участки посреди длинных сторон, поэтому угол всегда достаётся одному дому.
// Стили: 0 — старый дом со штукатуркой, 1 — кирпич, 2 — панель, 3 — стеклянный офис
// SOLID — что стоит в клетке 1×1 м: 0 — пусто, 1 — дом, 2 — другая постройка. По ней камера и ограды узнают, где стена
export const BUILDINGS = [], BLOCKS = [], SOLID = new Uint8Array(GN * GN);
export const solidAt = (x, z) => SOLID[clamp(Math.round(z + HALF), 0, GN - 1) * GN + clamp(Math.round(x + HALF), 0, GN - 1)];
function fill(P, v) {
  const xs = P.map(p => p[0]), zs = P.map(p => p[1]);
  for (let z = Math.max(-HALF, Math.ceil(Math.min(...zs))); z <= Math.min(HALF, Math.max(...zs)); z++) for (let x = Math.max(-HALF, Math.ceil(Math.min(...xs))); x <= Math.min(HALF, Math.max(...xs)); x++) {
    let c = false; for (let q = 0, w = P.length - 1; q < P.length; w = q++) if ((P[q][1] > z) !== (P[w][1] > z) && x < (P[w][0] - P[q][0]) * (z - P[q][1]) / (P[w][1] - P[q][1]) + P[q][0]) c = !c; if (c) SOLID[(z + HALF) * GN + x + HALF] = v;
  }
}
{
  const r = rng(77);
  const TINT = [[0xd8bd86, 0xe2d3b2, 0xc9937a, 0x9fb0a4, 0xb9bab2, 0xd6b096, 0x94a6b4, 0xcfc4ae], [0xffffff, 0xe8d8cc, 0xd9b9a8, 0xf0e6da], [0xc8c4b8, 0xb4b8b8, 0xcabfa6, 0xb7b2a6], [0x8fa6b4, 0x7f9a9c, 0x9aa0ac]], SEA = [0xf0e4cc, 0xe8cdb0, 0xd9e2dc, 0xf2ddc4, 0xc8dbe2, 0xe9d6d0];
  for (const l of contours(WALK, 0.5)) {
    if (perimeter(l) < 60) continue;
    const c = l.reduce((s, p) => [s[0] + p[0] / l.length, s[1] + p[1] / l.length], [0, 0]), outer = isOuter(l);
    if (!outer && perimeter(l) < 400 && inPark(...c)) continue;
    const n = l.length, cuts = [], pos = q => { const a = l[q.k], b = l[(q.k + 1) % n]; return [a[0] + (b[0] - a[0]) * q.t, a[1] + (b[1] - a[1]) * q.t]; };
    for (let k = 0; k < n; k++) { const a = l[k], b = l[(k + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 13) continue; const m = Math.max(1, Math.round(len / 21)); for (let i = 0; i < m; i++) cuts.push({ k, t: (i + 0.5 + (r() - 0.5) * 0.24) / m }); }
    let prev = -1;
    cuts.forEach((a, i) => {
      const b = cuts[(i + 1) % cuts.length], pts = [pos(a)]; let k = a.k;
      while (k !== b.k) { k = (k + 1) % n; pts.push(l[k]); }
      pts.push(pos(b));
      const A = pts[0], B = pts[pts.length - 1], Z = zone((A[0] + B[0]) / 2, (A[1] + B[1]) / 2); if (![A, B, pts[pts.length >> 1]].every(p => housed(...p))) return;
      const corner = pts.length > 3, q = r(), tall = Z === 'neon'; let style = tall ? (q < 0.74 ? 3 : q < 0.88 ? 1 : 2) : q < 0.46 ? 0 : q < 0.66 ? 1 : q < 0.82 ? 2 : 3;
      if (style === prev && !tall && r() < 0.6) style = (style + 1 + (r() * 2 | 0)) % 4; prev = style;
      const floors = [4 + (r() * 3 | 0), 4 + (r() * 4 | 0), 5 + (r() * 5 | 0), 5 + (r() * 5 | 0)][style] + (corner ? 1 : 0) + (tall ? (style === 3 ? 4 + (r() * r() * 13 | 0) : 2) : Z === 'sea' ? 1 : 0);
      const back = pts.map((p, j) => {
        let g; if (j === 0 || j === pts.length - 1) { const u = j ? pts[j - 1] : pts[0], v = j ? pts[j] : pts[1], L = Math.hypot(v[0] - u[0], v[1] - u[1]); g = [(v[1] - u[1]) / L, -(v[0] - u[0]) / L]; } else g = inward(p[0], p[1], 3);
        return [p[0] + g[0] * DEPTH, p[1] + g[1] * DEPTH];
      });
      if (back.some(p => roadD(...p) < WALK + 0.6)) return;                // за домом сразу другая улица: здесь не встанет
      const T = Z === 'sea' && style === 0 ? SEA : TINT[style]; BUILDINGS.push({ pts, back, style, floors, corner, zone: Z, H: GROUND_H + floors * FLOOR_H + 0.9, tint: T[r() * T.length | 0], seed: Math.floor(r() * 900) + 1, shop: style === 3 || r() < 0.72 }); fill([...pts, ...[...back].reverse()], 1);
    });
  }
}

// ---------------- крупные постройки за кольцом ----------------
// BLOCKS — прямоугольники, в которые можно врезаться и которые отбрасывают тень: их видят физика, камера и расчёт света.
// a — поворот, hx и hz — половины сторон, h — высота; thin — слишком тонкое для расчёта света
export const BOXCARS = [], PLANES = [{ x: -88, z: -302, a: 0.62, jet: true }, { x: 62, z: -291, a: -0.35 }, { x: 88, z: -296, a: -0.8 }], HANGARS = [-112, -74, 40, 78].map(x => ({ x, z: -256, w: 16, d: 13 })), CRANES = [286, 336, 386].map(x => ({ x, z: 312 })), SHIP = { x: 336, z: 351, l: 64, w: 10.5 };
export const STAND = { x: -254, z: 150, hx: 5.5, hz: 34 }, GANTRY = { x: -228, z: 118, w: 8.8 }, STORES = [{ x: 276, z: 153, hx: 25, hz: 9 }, { x: 384, z: 153, hx: 25, hz: 9 }];
const block = (x, z, a, hx, hz, h, o = {}) => { BLOCKS.push({ x, z, a, hx, hz, h, ...o }); if (o.thin) return; const c = Math.cos(a), n = Math.sin(a); fill([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + u * hx * c + v * hz * n, z - u * hx * n + v * hz * c]), 2); };
{
  const r = rng(616);                                        // контейнеры стоят рядами, между рядами 19 м: хватает на занос
  const stack = (x, z, n) => { for (const s of [-1.28, 1.28]) { const k = Math.max(1, Math.min(4, n + (r() * 3 | 0) - 1)); for (let i = 0; i < k; i++) BOXCARS.push({ x: x + (r() - 0.5) * 0.16, y: i * 2.6, z: z + s, a: Math.PI / 2 + (r() < 0.5 ? Math.PI : 0), c: r() * 7 | 0 }); block(x, z + s, 0, 6.1, 1.22, k * 2.6); } };
  for (const z of [192, 216, 240, 264]) for (let x = 352; x < 408; x += 12.9) if (r() < 0.9) stack(x, z, 2 + (r() * 2 | 0)); for (let x = 264; x < 306; x += 12.9) stack(x, 184, 3);
  for (const h of HANGARS) block(h.x, h.z, 0, h.w, h.d, 9.5); for (const b of STORES) block(b.x, b.z, 0, b.hx, b.hz, 8.6); block(STAND.x, STAND.z, 0, STAND.hx, STAND.hz, 6.4); block(SHIP.x, SHIP.z, 0, SHIP.l, SHIP.w, 9); block(TOWER.x, TOWER.z, 0.4, 7, 7, 8); block(104, -259, 0, 3.4, 3.4, 24);
  for (const c of CRANES) for (const x of [-8, 8]) for (const z of [-9.5, 9.5]) block(c.x + x, c.z + z, 0, 0.75, 0.9, 12, { thin: true }); for (const s of [-1, 1]) block(GANTRY.x + s * GANTRY.w, GANTRY.z, 0, 0.35, 0.35, 7, { thin: true });
  for (const s of [-1, 1]) { block(TUNNEL.x + s * (TUNNEL.w + 0.9), (TUNNEL.z0 + TUNNEL.z1) / 2, 0, 0.9, (TUNNEL.z1 - TUNNEL.z0) / 2, 9); block(WHEEL.x, WHEEL.z + s * 7.5, 0, 9, 0.8, 1.6, { thin: true }); }
  for (const p of PLANES) { const f = (u, v, hx, hz, h, y0) => block(p.x + u * Math.cos(p.a) + v * Math.sin(p.a), p.z - u * Math.sin(p.a) + v * Math.cos(p.a), p.a, hx, hz, h, { thin: true, y0 }); if (p.jet) { for (const [u, v] of [[-2.6, -2], [2.6, -2], [0, 13]]) f(u, v, 0.45, 0.6, 2.4); for (const s of [-1, 1]) f(s * 5.6, 1.6, 0.95, 1.9, 3, 0.9); f(0, 0, 1.6, 17, 5, 2.3); } else { f(0, 0.6, 0.75, 3.6, 2.2); f(0, 0.9, 5.4, 0.8, 2.6, 2.05); } }
}
// Холм над тоннелем: высота земли сверху. Внизу он обрезан подпорной стенкой
export function hillY(x, z) { const u = (x - HILL.x) / HILL.rx, v = (z - HILL.z) / HILL.rz, q = Math.max(Math.abs(u) ** 2.4, 0) + Math.abs(v) ** 5; return q >= 1 ? 0 : HILL.h * sstep(0, 0.75, 1 - q) + 0.8; }

// ---------------- разметка, светофоры, стоянки ----------------
export function resample(pts, step) {
  const out = []; let carry = 0, s = 0;
  for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 1e-6) continue; const tx = (bx - ax) / L, tz = (bz - az) / L; for (let d = carry; d < L; d += step) out.push({ x: ax + tx * d, z: az + tz * d, tx, tz, s: s + d }); carry = (carry - L) % step; if (carry < 0) carry += step; s += L; }
  return out;
}
export const MARKS = [], SIGNALS = [], PARKED = [];       // MARKS: x, z, угол, полуширина, полудлина, вид (0 — краска, 1 — накатанная колея)
{
  const r = rng(5), add = (x, z, a, hw, hl, k = 0) => MARKS.push(x, z, a, hw, hl, k);
  for (const road of ROADS) {
    if (road.gate || road.kind === 'air') continue;
    const S = resample(road.pts, 1), others = ROADS.filter(o => o !== road), wild = [];      // wild — рядом не улица, а полоса, трасса или площадка: переходов и светофоров там нет
    const near = S.map((p, i) => { let m = Math.hypot(p.x, p.z) - PLAZA; for (const o of others) { const d = roadDist(o, p.x, p.z) + (o.gate ? 2 : 0); if (d < m) { m = d; wild[i] = !!o.kind; } } for (const a of AREAS) if (a.o !== LOT) { const d = a.f(p.x, p.z) + 1; if (d < m) { m = d; wild[i] = true; } } return m; });
    const lat = (p, d) => [p.x - p.tz * d, p.z + p.tx * d];            // d > 0 — правая сторона по ходу
    const lane = road.four ? road.hw / 2 : 0, edge = road.park ? road.hw - 2.35 : 0;
    S.forEach((p, i) => {
      const o = near[i], a = Math.atan2(p.tx, p.tz), line = (d, hl = 0.52, hw = 0.065) => add(...lat(p, d), a, hw, hl);
      if (i % 2 === 0) for (const d of road.four ? [road.hw * 0.26, road.hw * 0.74] : [2.4]) for (const s of [-1, 1]) for (const w of [-0.78, 0.78]) add(...lat(p, s * d + w), a, 0.55, 1.4, 1);
      const cross = (v, w) => i && (near[i - 1] - v) * (w - v) <= 0 && near[i - 1] !== w;
      if (road.kind) {                                                  // серпантин и трасса: сплошные линии по краям, у серпантина ещё и двойная посередине
        if (road.kind === 'pass' && o > 1) { line(-0.13); line(0.13); } if (o > 1) for (const s of [-1, 1]) line(s * (road.hw - 0.35), 0.52, 0.075); return;
      }
      if (!wild[i] && cross(4.2, o)) for (const s of [-1, 1]) for (let d = 0.5; d < 18; d++) { const q = lat(p, s * d); if (roadD(...q) > -0.45) break; add(...q, a, 0.25, 2); }   // зебра
      if (cross(7.8, o)) {                                             // стоп-линия и светофор на въезде к перекрёстку
        const s = o < near[i - 1] ? 1 : -1, w = road.park ? edge : road.hw - 0.4; add(...lat(p, s * (w / 2 + 0.1)), a, w / 2 - 0.1, 0.2);
        const q = lat(p, s * (road.hw + 0.75)); if (!wild[i] && roadD(...q) > 0.3) SIGNALS.push({ x: q[0], z: q[1], a: a + (s > 0 ? Math.PI : 0), phase: Math.abs(p.tx) > Math.abs(p.tz) ? 0 : 1 });
        for (const d of road.four ? [road.hw * 0.26, road.hw * 0.74] : []) { const b = 5.5 * s, c = [p.x - p.tx * b, p.z - p.tz * b], f = (u, hw, hl) => add(c[0] + p.tx * u * s - p.tz * d * s, c[1] + p.tz * u * s + p.tx * d * s, a, hw, hl); f(-1, 0.08, 1.3); for (let k = 0; k < 8; k++) f(0.4 + k * 0.16, 0.36 * (1 - k / 8) + 0.02, 0.1); }
      }
      if (o < 8) return;
      if (road.four || o < 22) { line(-0.13); line(0.13); } else if (p.s % 9 < 3) line(0);
      if (lane && (o < 20 || p.s % 9 < 3)) { line(-lane); line(lane); }
      if (edge && o > 10) for (const s of [-1, 1]) { line(s * edge, 0.52, 0.05); if (i % 6 === 0) add(...lat(p, s * (edge + 1.15)), a + Math.PI / 2, 0.05, 1.1); }
      if (road.park && o > 15 && i % 6 === 3) for (const s of [-1, 1]) if (r() < (Math.max(Math.abs(p.x), Math.abs(p.z)) < 160 ? 0.62 : 0.26)) { const q = lat(p, s * (road.hw - 1.2)); if (roadD(...q) < -0.9 && roadD(...q) > -1.6) PARKED.push({ x: q[0], z: q[1], a: a + (s > 0 ? 0 : Math.PI) + (r() - 0.5) * 0.05, k: r() }); }
    });
  }
  for (const s of [-1, 1]) for (let i = 0; i <= 14; i++) { const x = LOT.x + (i - 7) * 2.7; if (s > 0 && Math.abs(x - 45) < 6) continue; add(x, LOT.z + s * (LOT.d - 2.9), 0, 0.055, 2.5); if (i < 14 && r() < 0.3 && !(s > 0 && Math.abs(x + 1.35 - 45) < 8)) PARKED.push({ x: x + 1.35, z: LOT.z + s * (LOT.d - 2.9), a: s > 0 ? 0 : Math.PI, k: r() }); }
  for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2; add(45 + Math.sin(a) * 11, 45 + Math.cos(a) * 11, a + Math.PI / 2, 0.06, 1.26); }   // круг для «пончиков»
  for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; add(Math.sin(a) * 19, Math.cos(a) * 19, a + Math.PI / 2, 0.065, 0.9); }   // круговое движение
  // взлётная полоса: осевая, края, «пианино» у торцов, номера и следы резины от посадок
  const Z = -352, Q = Math.PI / 2, SEG = { 0: 'abcdef', 7: 'abc', 9: 'abcdfg', 2: 'abdeg' }, digit = (n, x, z, s) => { for (const [k, u, v, along] of [['a', 0, 4.4, 0], ['g', 0, 0, 0], ['d', 0, -4.4, 0], ['f', -1.7, 2.2, 1], ['b', 1.7, 2.2, 1], ['e', -1.7, -2.2, 1], ['c', 1.7, -2.2, 1]]) if (SEG[n].includes(k)) add(x + v * s, z + u * s, Q, along ? 0.42 : 2.1, along ? 2.6 : 0.42); };
  for (let x = -330; x <= 330; x += 50) add(x, Z, Q, 0.25, 15); for (const s of [-1, 1]) { for (let x = -396; x < 397; x += 8) add(x, Z + s * 16.4, Q, 0.42, 4.2); for (let k = 0; k < 8; k++) for (const e of [-1, 1]) add(e * 384, Z + s * (2.2 + k * 1.85), Q, 0.55, 11); for (const [d, m] of [[318, 3], [268, 2], [218, 1]]) for (let k = 0; k < m; k++) for (const e of [-1, 1]) add(e * d, Z + s * (5.5 + k * 1.6), Q, 0.5, 9); }
  for (const [x, s, n] of [[-360, 1, [0, 9]], [360, -1, [2, 7]]]) n.forEach((d, i) => digit(d, x, Z + (i ? 3.2 : -3.2) * s, s)); for (let i = 0; i < 150; i++) { const e = i & 1 ? 1 : -1; add(e * (205 + r() * 130), Z + (r() < 0.5 ? -1 : 1) * (1.2 + r() * 3), Q, 0.5, 8 + r() * 12, 1); }
  // стоянка самолётов: рулёжные линии; причал: ряды мест под контейнеры и два круга для заноса; старт гоночной трассы
  for (let x = -124; x < 104; x += 3) if (x % 9) add(x, -320, Q, 0.09, 1.6); for (const p of PLANES) for (let k = 0; k < 9; k++) add(p.x + (k - 3) * 1.2 * Math.sin(p.a), Math.min(-276, p.z + (k - 3) * 1.2 * Math.cos(p.a)), p.a, 0.09, 0.65);
  for (const z of [192, 216, 240, 264]) for (let x = 345.5; x < 412; x += 12.9) add(x, z, 0, 0.07, 3.2); for (const q of [13, 22]) for (let i = 0, n = Math.round(q * 2.4); i < n; i++) { const a = i / n * Math.PI * 2; add(292 + Math.sin(a) * q, 246 + Math.cos(a) * q, a + Q, 0.07, q * 1.36 / n * 2.2); }
  for (let i = 0; i < 14; i++) for (let k = 0; k < 2; k++) if ((i + k) & 1) add(GANTRY.x - 6.5 + i, GANTRY.z - 0.5 + k, 0, 0.5, 0.5); for (let k = 0; k < 6; k++) add(GANTRY.x + (k & 1 ? 2.8 : -2.8), GANTRY.z - 5 - k * 5, Q, 0.06, 1.3);
}

// ---------------- фонари и деревья вдоль бордюров ----------------
export const LAMPS = [], TREES = [];
{
  const r = rng(31), along = (level, gap, start, fn) => contours(level, 0.25).forEach(l => {
    const S = resample([...l, l[0]], 1), n = Math.max(1, Math.round(S.length / gap)); if (S.length < 40) return;
    for (let i = 0; i < n; i++) { const p = S[Math.floor((i + start) * S.length / n) % S.length]; fn(p, [-p.tz, p.tx]); }
  });
  const lone = ROADS.filter(q => q.kind === 'air' || q.kind === 'track'), bare = (x, z) => lone.some(q => roadDist(q, x, z) < 6) || AREAS.some(a => a.f(x, z) < 5) || Math.abs(x - TUNNEL.x) < 16 && z > TUNNEL.z0 - 8 && z < TUNNEL.z1 + 8;
  along(0.75, 31, 0.3, (p, n) => { if (!bare(p.x, p.z)) LAMPS.push({ x: p.x, z: p.z, nx: n[0], nz: n[1], h: 8.4, arm: 2.1 }); });
  // мачты освещения: аэродром, причал, автодром. Лампы тоннеля горят и днём
  const mast = (x, z, nx, nz) => { const l = Math.hypot(nx, nz); LAMPS.push({ x, z, nx: nx / l, nz: nz / l, h: 15, arm: 3.7, big: true }); };
  for (const [x, z, nx, nz] of [[-134, -270, 1, -1], [-52, -268, 0, -1], [18, -268, 0, -1], [114, -270, -1, -1], [240, 172, 1, 1], [420, 176, -1, 1], [241, 214, 1, 0], [242, 254, 1, 0], [240, 322, 1, -1], [420, 322, -1, -1], [336, 170, 0, 1], [344.8, 216, -1, 0], [344.8, 264, -1, 0], [297, 180.6, 0, 1], [292, 246, 1, 0], [311, 323, 0, -1], [361, 323, 0, -1], [-216, 104, -1, 0], [-216, 200, -1, 0], [-316, 172, 1, 0], [-248, 262, 0, -1], [-376, 112, 1, 0], [-352, 246, 1, -1], [-286, 88, -1, 1]]) mast(x, z, nx, nz);
  for (let i = 0; i < 10; i++) { const x = -340 + i * 80, s = (i & 1) && Math.abs(x) > 140 ? 1 : -1; mast(x, -352 + s * 21.6, 0, -s); }      // вдоль полосы по очереди с двух сторон
  for (let i = 0, z = TUNNEL.z0 + 6; z < TUNNEL.z1; z += 11, i++) LAMPS.push({ x: TUNNEL.x + (i & 1 ? 4.5 : -4.5), z, nx: 0, nz: 0, h: TUNNEL.h - 0.35, arm: 0, tun: true }); for (const [x, z] of [[-7, 358], [47, 358], [-7, 400], [47, 400]]) LAMPS.push({ x, z, nx: x < 20 ? 0.8 : -0.8, nz: z < 380 ? 0.6 : -0.6, h: 8.4, arm: 2.1 });
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) LAMPS.push({ x: LOT.x + x * (LOT.w + 1.2), z: LOT.z + z * (LOT.d + 1.2), nx: -x * 0.707, nz: -z * 0.707, h: 11, arm: 1.6, big: true });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78; LAMPS.push({ x: Math.sin(a) * 9.6, z: Math.cos(a) * 9.6, nx: Math.sin(a), nz: Math.cos(a), h: 8.4, arm: 2.1 }); }
  const free = (x, z, d) => LAMPS.every(l => Math.hypot(l.x - x, l.z - z) > d) && SIGNALS.every(l => Math.hypot(l.x - x, l.z - z) > 4.5);
  const wide = ROADS.filter(q => q.trees);
  along(1.35, 8.5, 0, p => { if (r() < 0.8 && free(p.x, p.z, 2.6) && wide.some(q => roadDist(q, p.x, p.z) < 2) && Math.hypot(p.x, p.z) > PLAZA + 4 && zone(p.x, p.z) !== 'air' && !AREAS.some(a => a.f(p.x, p.z) < 4)) TREES.push({ x: p.x, z: p.z, s: 0.8 + r() * 0.35, k: r(), pit: !green(p.x, p.z) }); });
  for (let i = 0; i < 400 && TREES.length < 400; i++) { const x = PARK.x + (r() - 0.5) * 80, z = PARK.z + (r() - 0.5) * 84; if (roadD(x, z) > 5.5 && inPark(x, z) && TREES.every(t => Math.hypot(t.x - x, t.z - z) > 5.2)) TREES.push({ x, z, s: 0.9 + r() * 0.6, k: r() }); }
  // лес: гуще всего вокруг серпантина и на холме, пояс вдоль ограды прячет край карты. У самой дороги деревьев нет: туда вылетают
  const wood = (n, x0, z0, x1, z1, gap, d, fir) => { const l = TREES.slice(), K = new Map(), key = (x, z) => Math.floor(x / 8) + '|' + Math.floor(z / 8), put = t => { const k = key(t.x, t.z); K.has(k) ? K.get(k).push(t) : K.set(k, [t]); }; l.forEach(put);
    for (let i = 0; i < n; i++) { const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), y = hillY(x, z); if (roadD(x, z) < d && y < 3 || solidAt(x, z) || Math.hypot(x - TOWER.x, z - TOWER.z) < 15 || y && y < 2 || Math.abs(x - TUNNEL.x) < 15 && z > TUNNEL.z0 - 26 && z < TUNNEL.z1 + 26 && (z < TUNNEL.z0 + 5 || z > TUNNEL.z1 - 5)) continue; let ok = LAMPS.every(q => Math.hypot(q.x - x, q.z - z) > 2.4);
      for (let a = -1; a < 2 && ok; a++) for (let b = -1; b < 2 && ok; b++) ok = !(K.get(key(x + a * 8, z + b * 8)) || []).some(t => Math.hypot(t.x - x, t.z - z) < gap); if (!ok) continue; const t = { x, z, y: y > 2 ? y - 0.3 : 0, s: 0.85 + r() * 0.7, k: r(), fir: r() < fir }; TREES.push(t); put(t); } };
  wood(1500, -446, -260, -199, -4, 6.4, 5, 0.62); wood(420, -446, -446, 446, -386, 8, 14, 0.7); wood(260, -446, 8, -424, 290, 7, 13, 0.5); wood(260, -418, 30, -200, 300, 11, 11, 0.4); wood(160, 160, -326, 446, -272, 9, 13, 0.6); wood(120, -380, -330, -150, -266, 9, 9, 0.6);
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28 + 0.2; TREES.push({ x: Math.cos(a) * 5.4, z: Math.sin(a) * 5.4, s: 0.75, k: r() }); }
  for (const [x0, x1, z] of [[22, 68, 15.2], [22, 38, 74.6]]) for (let x = x0; x < x1; x += 7) if (roadD(x, z) > 1.2 && free(x, z, 2.4)) TREES.push({ x, z, s: 0.75, k: r() });
}
