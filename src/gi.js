// gi.js — отражённый свет. Город разбит на кубики 4 м. Из каждого пустого кубика у дороги один раз пускаем 64 луча и
// запоминаем, во что они попали; дальше четыре отскока света — это просто сложение чисел, поэтому смена
// времени суток занимает доли секунды. Результат (сферические гармоники L1) лежит в 3D-текстуре.
// Над крышами, во дворах и в чистом поле лучи не пускаем: там почти открытое небо, и его свет один на всех
import * as THREE from 'three';
import { clamp, sstep } from './util.js';
import { BUILDINGS, BLOCKS, LAMPS, PARK, HALF, TUNNEL, roadD, zone, housed, shore, hillY, DEPTH, WALK } from './plan.js';

export const CELL = 4, NX = HALF / 2, NY = 13, NZ = HALF / 2, GO = [-HALF, -4, -HALF];
const NV = NX * NY * NZ, NR = 64, VI = (i, j, k) => i + NX * (j + NY * k);
const vox = new Uint8Array(NV).fill(2), owner = new Int16Array(NV).fill(-1);      // 0 — стена или земля, 1 — считаем свет, 2 — пусто, но свет берём общий
const DIR6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], hit = { v: 0, d: 0 };
export const GI = { tex: null, data: null, skySH: new Float32Array(12) };
let open, fv, fd, hits, dirs, used, near, alb, emi, neon, wallN, landN;
const TOP = { neon: 11, old: 8, sea: 8, port: 5, pier: 5 };      // до какого этажа сетки считаем: выше домов района уже небо

function fillCity() {
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) {
    vox[VI(i, 0, k)] = 0;
    const x = GO[0] + (i + 0.5) * CELL, z = GO[2] + (k + 0.5) * CELL, d = roadD(x, z), q = zone(x, z), H = hillY(x, z), wild = !housed(x, z);
    if (z < shore(x) + 8 && d < (wild ? 11 : 7) || Math.hypot(x - PARK.x, z - PARK.z) < PARK.r) for (let j = 1; j <= (TOP[q] || 4); j++) vox[VI(i, j, k)] = 1;
    if (d > WALK + DEPTH - 1 && !wild && Math.hypot(x - PARK.x, z - PARK.z) > PARK.r) for (let j = 1; j < 3; j++) vox[VI(i, j, k)] = 0;
    if (H > 2) for (let j = 1; GO[1] + (j + 0.5) * CELL < H; j++) if (j > 2 || Math.abs(x - TUNNEL.x) > TUNNEL.w) vox[VI(i, j, k)] = 0;
  }
  const solid = (P, H, n) => { const xs = P.map(p => p[0]), zs = P.map(p => p[1]), a = (v, o) => Math.floor((v - o) / CELL);
    for (let k = Math.max(0, a(Math.min(...zs), GO[2])); k <= Math.min(NZ - 1, a(Math.max(...zs), GO[2])); k++) for (let i = Math.max(0, a(Math.min(...xs), GO[0])); i <= Math.min(NX - 1, a(Math.max(...xs), GO[0])); i++) {
      const x = GO[0] + (i + 0.5) * CELL, z = GO[2] + (k + 0.5) * CELL; let c = false;
      for (let q = 0, w = P.length - 1; q < P.length; w = q++) if ((P[q][1] > z) !== (P[w][1] > z) && x < (P[w][0] - P[q][0]) * (z - P[q][1]) / (P[w][1] - P[q][1]) + P[q][0]) c = !c;
      if (c) for (let j = 1; j < NY && GO[1] + (j + 0.5) * CELL < H; j++) { vox[VI(i, j, k)] = 0; owner[VI(i, j, k)] = n; }
    } };
  BUILDINGS.forEach((b, n) => solid([...b.pts, ...[...b.back].reverse()], b.H, n));
  for (const b of BLOCKS) if (!b.thin) { const c = Math.cos(b.a), n = Math.sin(b.a), hx = Math.max(b.hx, 1.9), hz = Math.max(b.hz, 1.9); solid([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [b.x + u * hx * c + v * hz * n, b.z - u * hx * n + v * hz * c]), b.h, -1); }
}
// Обход кубиков вдоль луча (Аманатидес — Ву). Координаты в кубиках, ответ — расстояние до стены
function voxRay(x, y, z, dx, dy, dz, max = 1e9) {
  let i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), v = VI(i, j, k);
  const si = dx > 0 ? 1 : -1, sj = dy > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1, ai = Math.abs(1 / dx), aj = Math.abs(1 / dy), ak = Math.abs(1 / dz);
  let ti = (dx > 0 ? i + 1 - x : x - i) * ai, tj = (dy > 0 ? j + 1 - y : y - j) * aj, tk = (dz > 0 ? k + 1 - z : z - k) * ak;
  for (;;) {
    let t, d;
    if (ti < tj && ti < tk) { t = ti; ti += ai; i += si; d = si > 0 ? 0 : 1; if (i < 0 || i >= NX) return Infinity; }
    else if (tj < tk) { t = tj; tj += aj; j += sj; d = sj > 0 ? 2 : 3; if (j < 0 || j >= NY) return Infinity; }
    else { t = tk; tk += ak; k += sk; d = sk > 0 ? 4 : 5; if (k < 0 || k >= NZ) return Infinity; }
    if (t > max) return Infinity;
    const n = VI(i, j, k);
    if (vox[n] === 0) { hit.v = v; hit.d = d; return t; }
    v = n;
  }
}
const pos = v => [v % NX + 0.5, (v / NX | 0) % NY + 0.5, (v / (NX * NY) | 0) + 0.5];

export function traceCity() {
  fillCity();
  const pid = new Int32Array(NV).fill(-1), faceOf = new Int32Array(NV * 6).fill(-1), tint = new THREE.Color(), al = [], em = [], ne = [], GLOW = [[1, 0.12, 0.55], [0.1, 0.55, 1], [0.6, 0.2, 1], [0.05, 0.9, 0.7]]; open = []; fv = []; fd = [];
  for (let v = 0; v < NV; v++) {
    if (vox[v] !== 1) continue;
    pid[v] = open.length; open.push(v); const i = v % NX, j = (v / NX | 0) % NY, k = v / (NX * NY) | 0;
    for (let d = 0; d < 6; d++) {
      const I = i + DIR6[d][0], J = j + DIR6[d][1], K = k + DIR6[d][2]; if (I < 0 || J < 0 || K < 0 || I >= NX || J >= NY || K >= NZ) continue;
      const w = VI(I, J, K); if (vox[w]) continue;
      faceOf[v * 6 + d] = fv.length; fv.push(pid[v]); fd.push(d);
      const x = GO[0] + (i + 0.5) * CELL, z = GO[2] + (k + 0.5) * CELL, b = BUILDINGS[owner[w]];
      if (d === 3) { const q = roadD(x, z); if (j > 1) al.push(0.12, 0.12, 0.12); else if (z > shore(x)) al.push(0.02, 0.03, 0.035); else if (q < 0) al.push(0.075, 0.074, 0.073); else if (!housed(x, z) || q > 5) al.push(0.11, 0.12, 0.05); else al.push(0.26, 0.25, 0.23); em.push(0); ne.push(0, 0, 0); }
      else if (b) { tint.set(b.tint); const s = [0.62, 0.32, 0.55, 0.3][b.style]; al.push(tint.r * s, tint.g * s * (b.style === 1 ? 0.6 : 1), tint.b * s * (b.style === 1 ? 0.45 : 1)); em.push(j === 1 && b.shop ? 2.4 : 1); const c = GLOW[b.seed & 3], w = b.zone === 'neon' && j < 4 ? 1 / j : 0; ne.push(c[0] * w, c[1] * w, c[2] * w); }      // в квартале высоток вывески подкрашивают воздух
      else { al.push(0.25, 0.24, 0.22); em.push(0); ne.push(0, 0, 0); }
    }
  }
  wallN = fv.length; landN = wallN + 1; alb = Float32Array.from(al); emi = Float32Array.from(em); neon = Float32Array.from(ne); dirs = [];      // две лишние грани — «стена вообще» и «земля вообще»: в них попадают лучи, ушедшие далеко от дорог
  for (let i = 0; i < NR; i++) { const y = 1 - (i + 0.5) / NR * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996 + 0.3; dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  hits = new Int32Array(open.length * NR);
  for (let p = 0, q = 0; p < open.length; p++) { const [x, y, z] = pos(open[p]); for (let r = 0; r < NR; r++, q++) { const d = dirs[r]; let f = -1; if (voxRay(x, y, z, d[0], d[1], d[2]) !== Infinity) { f = faceOf[hit.v * 6 + hit.d]; if (f < 0) f = hit.d === 3 ? landN : wallN; } hits[q] = f; } }
  // кубики внутри домов заполняем средним по соседям, иначе фильтрация текстуры потянет из стен черноту
  used = [...open]; near = []; const slot = new Map();
  for (let p = 0; p < open.length; p++) {
    const v = open[p], i = v % NX, j = (v / NX | 0) % NY, k = v / (NX * NY) | 0;
    for (let c = Math.max(0, k - 1); c <= Math.min(NZ - 1, k + 1); c++) for (let b = Math.max(0, j - 1); b <= Math.min(NY - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(NX - 1, i + 1); a++) { const w = VI(a, b, c); if (vox[w]) continue; let l = slot.get(w); if (!l) { slot.set(w, l = []); used.push(w); near.push(l); } l.push(p); }
  }
  GI.data = new Uint16Array(NX * NY * 3 * NZ * 4);           // три «этажа» по высоте: красный, зелёный, синий
  GI.tex = new THREE.Data3DTexture(GI.data, NX, NY * 3, NZ);
  Object.assign(GI.tex, { format: THREE.RGBAFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 4 });
  GI.sh = new Float32Array(used.length * 12); GI.at = pid;
}

// L: { sunD (куда летит свет), sunI, sunC, skyTop, skySide, skyK, lampI, lampC, winI, winC, neonI }
export function relight(L) {
  const F = fv.length, P = open.length, E = new Float32Array(F * 3), rad = new Float32Array((F + 2) * 3), sh = GI.sh, S = L.sunD, sc = [L.sunC.r * L.sunI, L.sunC.g * L.sunI, L.sunC.b * L.sunI]; sh.fill(0);
  const kw = 4 * Math.PI / NR * 0.25, kv = 4 * Math.PI / NR * 0.42;                        // 0,5 по формуле; чуть меньше — без «звона»
  for (let f = 0; f < F; f++) {                               // прямое солнце на каждую грань, тень проверяем четырьмя лучами
    const n = DIR6[fd[f]], cos = S.x * n[0] + S.y * n[1] + S.z * n[2]; if (cos <= 0 || !L.sunI) continue;
    const c = pos(open[fv[f]]), x = c[0] + n[0] * 0.45, y = c[1] + n[1] * 0.45, z = c[2] + n[2] * 0.45; let s = 0;
    for (const [a, b] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) if (voxRay(x + (n[0] ? 0 : a), y + (n[1] ? 0 : n[0] ? a : b), z + (n[2] ? 0 : b), -S.x, -S.y, -S.z) === Infinity) s += cos / 4;
    for (let q = 0; q < 3; q++) E[f * 3 + q] = s * sc[q];
  }
  // прямой свет фонарей кладём прямо в кубики вокруг лампы
  const lamp = new Float32Array(P * 12), lc = [L.lampC.r, L.lampC.g, L.lampC.b];
  for (const l of LAMPS) {
    if (!L.lampI && !l.tun) continue;
    const px = (l.x + l.nx * l.arm - GO[0]) / CELL, py = (l.h - 0.2 - GO[1]) / CELL, pz = (l.z + l.nz * l.arm - GO[2]) / CELL, I = l.tun ? Math.max(L.lampI, 150) * 0.8 : L.lampI * (l.big ? Math.max(2.2, (l.h / 8.4) ** 2) : 1), r = 5;
    for (let k = Math.max(0, px * 0 + Math.floor(pz) - r); k <= Math.min(NZ - 1, Math.floor(pz) + r); k++) for (let j = 1; j <= Math.min(NY - 1, Math.floor(py)); j++) for (let i = Math.max(0, Math.floor(px) - r); i <= Math.min(NX - 1, Math.floor(px) + r); i++) {
      const p = GI.at[VI(i, j, k)]; if (p < 0) continue;
      const dx = px - i - 0.5, dy = py - j - 0.5, dz = pz - k - 0.5, D = Math.hypot(dx, dy, dz) || 0.1, ux = dx / D, uy = dy / D, uz = dz / D, cone = sstep(0.16, 0.62, uy); if (!cone || (D > 1.2 && voxRay(i + 0.5, j + 0.5, k + 0.5, ux + 1e-7, uy + 1e-7, uz + 1e-7, D - 0.7) !== Infinity)) continue;
      const e = I * cone / Math.max((D * CELL) ** 2, 9), o = p * 12;
      for (let q = 0; q < 3; q++) { const v = e * lc[q]; lamp[o + q * 4] += v * ux * 0.42; lamp[o + q * 4 + 1] += v * uy * 0.42; lamp[o + q * 4 + 2] += v * uz * 0.42; lamp[o + q * 4 + 3] += v * 0.25; }
    }
  }
  const sky = new Float32Array(NR * 3), mix = new THREE.Color(), W = [L.winC.r * L.winI, L.winC.g * L.winI, L.winC.b * L.winI], K = GI.skySH.fill(0);
  dirs.forEach((d, r) => {
    mix.copy(L.skySide); if (d[1] > 0) mix.lerp(L.skyTop, Math.pow(d[1], 0.6)); else mix.multiplyScalar(0.35);
    const g = L.sunI ? Math.pow(Math.max(0, -(S.x * d[0] + S.y * d[1] + S.z * d[2])), 8) * L.glow : 0, c = [mix.r * L.skyK + g * L.sunC.r, mix.g * L.skyK + g * L.sunC.g, mix.b * L.skyK + g * L.sunC.b]; sky.set(c, r * 3);
    for (let q = 0; q < 3; q++) { K[q * 4] += c[q] * d[0] * kv; K[q * 4 + 1] += c[q] * d[1] * kv; K[q * 4 + 2] += c[q] * d[2] * kv; K[q * 4 + 3] += c[q] * kw; }
  });
  for (let b = 0; b < 4; b++) {
    const mean = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let f = 0; f < F; f++) { const q = fv[f] * 12, n = DIR6[fd[f]]; for (let c = 0; c < 3; c++) { const s = q + c * 4, irr = Math.max(0, sh[s + 3] - sh[s] * n[0] - sh[s + 1] * n[1] - sh[s + 2] * n[2]) + Math.max(0, lamp[s + 3] - lamp[s] * n[0] - lamp[s + 1] * n[1] - lamp[s + 2] * n[2]); const v = rad[f * 3 + c] = alb[f * 3 + c] / Math.PI * (E[f * 3 + c] + irr) + emi[f] * W[c] + neon[f * 3 + c] * L.neonI; mean[(fd[f] === 3 ? 4 : 0) + c] += v; } mean[fd[f] === 3 ? 7 : 3]++; }
    for (let c = 0; c < 3; c++) { rad[wallN * 3 + c] = mean[c] / Math.max(1, mean[3]); rad[landN * 3 + c] = mean[4 + c] / Math.max(1, mean[7]); }
    for (let p = 0, q = 0; p < P; p++) {
      const s = p * 12; let rx = 0, ry = 0, rz = 0, rw = 0, gx = 0, gy = 0, gz = 0, gw = 0, bx = 0, by = 0, bz = 0, bw = 0;
      for (let r = 0; r < NR; r++, q++) {
        const f = hits[q], a = f < 0 ? sky : rad, o = (f < 0 ? r : f) * 3, cr = a[o], cg = a[o + 1], cb = a[o + 2], d = dirs[r], x = d[0], y = d[1], z = d[2];
        rx += cr * x; ry += cr * y; rz += cr * z; rw += cr; gx += cg * x; gy += cg * y; gz += cg * z; gw += cg; bx += cb * x; by += cb * y; bz += cb * z; bw += cb;
      }
      sh[s] = rx * kv; sh[s + 1] = ry * kv; sh[s + 2] = rz * kv; sh[s + 3] = rw * kw; sh[s + 4] = gx * kv; sh[s + 5] = gy * kv; sh[s + 6] = gz * kv; sh[s + 7] = gw * kw; sh[s + 8] = bx * kv; sh[s + 9] = by * kv; sh[s + 10] = bz * kv; sh[s + 11] = bw * kw;
    }
  }
  for (let i = 0; i < lamp.length; i++) sh[i] += lamp[i];
  for (let u = P, n = 0; u < used.length; u++, n++) { const l = near[n]; for (const q of l) for (let c = 0; c < 12; c++) sh[u * 12 + c] += sh[q * 12 + c] / l.length; }
  // всё остальное — под открытым небом: сверху светит небо, снизу — земля
  const H = THREE.DataUtils.toHalfFloat, O = new Float32Array(12); dirs.forEach((d, r) => { for (let c = 0; c < 3; c++) { const v = d[1] > 0 ? sky[r * 3 + c] : rad[landN * 3 + c]; O[c * 4] += v * d[0] * kv; O[c * 4 + 1] += v * d[1] * kv; O[c * 4 + 2] += v * d[2] * kv; O[c * 4 + 3] += v * kw; } });
  GI.open = O; const h = Array.from(O, H); for (let v = 0; v < NV; v++) if (vox[v] === 2) { const base = v % (NX * NY) + (v / (NX * NY) | 0) * NX * NY * 3; for (let k = 0; k < 3; k++) { const o = (base + k * NX * NY) * 4; for (let q = 0; q < 4; q++) GI.data[o + q] = h[k * 4 + q]; } }
  for (let u = 0, s = 0; u < used.length; u++) { const v = used[u], base = v % (NX * NY) + (v / (NX * NY) | 0) * NX * NY * 3; for (let k = 0; k < 3; k++) { const o = (base + k * NX * NY) * 4; for (let q = 0; q < 4; q++, s++) GI.data[o + q] = H(sh[s]); } }
  GI.tex.needsUpdate = true;
}
// освещённость в точке для процессора: цвет дыма, привыкание глаз
export function giAt(x, y, z, out) {
  const p = GI.at[VI(clamp(Math.floor((x - GO[0]) / CELL), 0, NX - 1), clamp(Math.floor((y - GO[1]) / CELL), 1, NY - 1), clamp(Math.floor((z - GO[2]) / CELL), 0, NZ - 1))] * 12;
  return p < 0 ? GI.open ? out.setRGB(GI.open[3], GI.open[7], GI.open[11]) : out : out.setRGB(GI.sh[p + 3], GI.sh[p + 7], GI.sh[p + 11]);
}
