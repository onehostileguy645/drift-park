// places.js — районы за кольцом: аэродром, порт, автодром, серпантин, тоннель, телебашня, пирс с колесом обозрения, мост на горизонте
import * as THREE from 'three';
import { TAU, V3, rng } from './util.js';
import { scene, put, at, box, cyl, lathe, rod, sweep, geoOf, assemble, instances } from './core.js';
import { ROADS, BLOCKS, BOXCARS, PLANES, HANGARS, CRANES, SHIP, STAND, GANTRY, STORES, TUNNEL, HILL, WHEEL, TOWER, CURB, AREAS, APRON, contours, isOuter, roadD, roadDist, resample, hillY, curbH, zone, solidAt, shore } from './plan.js';
import { M, paintOf, plasticOf, corrOf, glowOf, glowMat } from './materials.js';
import { BOARD } from './textures.js';

const PI = Math.PI, road = id => ROADS.find(r => r.id === id);
// Щит с надписью: одна плоскость, повёрнутая лицом к +z
function sign(name, w, h) { const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv, [u, v, du, dv] = BOARD[name]; for (let i = 0; i < 4; i++) uv.setXY(i, u + uv.getX(i) * du, v + uv.getY(i) * dv); return g; }
// Тело по восьми углам: сначала четыре нижних, потом четыре верхних, по кругу. Так сделаны крылья и кили
function hexa(P) {
  const p = [], u = [], c = P.reduce((s, q) => s.add(V3(...q)), V3()).multiplyScalar(1 / 8), a = V3(), b = V3(), n = V3();
  for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) { const q = f.map(i => V3(...P[i])); n.crossVectors(a.subVectors(q[1], q[0]), b.subVectors(q[2], q[0])); if (n.dot(a.addVectors(q[0], q[2]).multiplyScalar(0.5).sub(c)) < 0) q.reverse(); for (const i of [0, 1, 2, 0, 2, 3]) { p.push(q[i].x, q[i].y, q[i].z); u.push(q[i].x, q[i].z); } }
  return geoOf(p, null, u);
}
// Плоская пластина: четыре угла в плане [x, y, z] и толщина
const tiled = (g, u, v) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * u, a.getY(i) * v); return g; };      // повторить текстуру по окружности и по высоте
const slab = (q, t) => hexa([...q, ...q.map(([x, y, z]) => [x, y + t, z])]);

// ---------------- порт ----------------
const CC = [0x9c2f22, 0x1f4e86, 0x2f6b4a, 0xc4661a, 0x8a8d90, 0xb9b3a4, 0xc79a26];
function boxcar(c) {                                         // сорокафутовый контейнер, длинная сторона вдоль z
  const p = paintOf(new THREE.Color(CC[c]).multiplyScalar(0.7).getHex()); put(corrOf(CC[c]), box(2.38, 2.48, 12.1), 0, 1.3, 0);
  for (const x of [-1.16, 1.16]) { for (const z of [-6.02, 6.02]) put(p, box(0.17, 2.59, 0.17), x, 1.295, z); for (const y of [0.08, 2.52]) put(p, box(0.12, 0.14, 11.9), x, y, 0); } for (const x of [-0.75, -0.3, 0.3, 0.75]) put(M.steel, box(0.04, 2.3, 0.04), x, 1.3, 6.09);
}
function port() {
  for (const b of BOXCARS) at(b.x, b.y, b.z, b.a, () => boxcar(b.c));
  const f = paintOf(0xd4581a), w = paintOf(0xd9d5ca), dark = paintOf(0x22262a), lamp = glowOf(0xfff0d0, 7), red = glowOf(0xff2010, 12, M.blink);
  CRANES.forEach((c, k) => at(c.x, 0, c.z, 0, () => {          // причальный кран: стрела смотрит в море, под ней тележка с контейнером
    const reach = 22 + k * 9;
    for (const x of [-8, 8]) { for (const z of [-9.5, 9.5]) { put(f, box(1.3, 25.4, 1.3), x, 13.5, z); put(dark, box(1.3, 1.1, 1.7), x, 0.62, z); } put(f, box(1.2, 1.5, 20.4), x, 26, 0); put(f, box(1, 1, 17.8), x, 9, 0); rod(f, [x, 9.4, -9], [x, 25.4, 9], 0.28); rod(f, [x, 26.6, 8.5], [x * 0.2, 45, 4], 0.42); rod(f, [x, 26.6, -8.5], [x * 0.2, 45, 4], 0.3); }
    for (const z of [-9.5, 9.5]) { put(f, box(16, 1.4, 1.1), 0, 9, z); put(f, box(16, 1.4, 1.1), 0, 26, z); }
    for (const x of [-2.6, 2.6]) { put(w, box(0.9, 1.7, 74), x, 28, 21); for (const z of [-14, 28, 55]) rod(dark, [x * 0.6, 45, 4], [x, 28.8, z], 0.09); } for (let z = -14; z < 58; z += 6) put(w, box(5.2, 0.5, 0.4), 0, 28.4, z);
    put(f, box(4.4, 0.8, 0.8), 0, 45, 4); put(w, box(6.4, 4, 9), 0, 31, -9); put(dark, box(6.5, 0.3, 9.2), 0, 33.1, -9); put(dark, box(4.4, 1.1, 4), 0, 26.7, reach); put(M.glass, box(2.1, 2.1, 2.4), 2.9, 25, reach - 2.4); put(dark, box(2.2, 0.2, 2.5), 2.9, 26.1, reach - 2.4); put(dark, box(12, 0.5, 2.4), 0, 15 - k * 2, reach);
    for (const x of [-4, 4]) for (const z of [-0.9, 0.9]) rod(dark, [x * 0.4, 26.4, reach + z], [x, 15.2 - k * 2, reach + z], 0.035, 0.035, 4, true); at(0, 12.1 - k * 2, reach, PI / 2, () => boxcar((k * 3 + 1) % 7));
    for (const z of [-4, 10, 26, 44]) put(lamp, box(0.9, 0.16, 0.5), z % 4 ? 2.6 : -2.6, 27.05, z); for (const [y, z] of [[45.7, 4], [29.2, 58], [29.2, -16]]) put(red, box(0.5, 0.5, 0.5), 0, y, z);
  }));
  STORES.forEach((b, k) => at(b.x, curbH(b.x, b.z), b.z, 0, () => {
    const L = b.hx * 2, D = b.hz * 2; put(corrOf(k ? 0x7a8c78 : 0x6d8794), box(L, 7, D), 0, 3.5, 0); for (const s of [-1, 1]) put(corrOf(0x8f9498), box(L + 0.8, 0.14, D / 2 + 0.7), 0, 7.62, s * (D / 4 + 0.1), s * 0.15);
    for (const s of [-1, 1]) put(corrOf(k ? 0x7a8c78 : 0x6d8794), slab([[s * L / 2, 6.9, -D / 2], [s * (L / 2 - 0.3), 6.9, -D / 2], [s * (L / 2 - 0.3), 6.9, D / 2], [s * L / 2, 6.9, D / 2]], 0.75)); put(M.concrete, box(L + 0.3, 0.7, D + 0.3), 0, 0.3, 0);
    for (let i = 0; i < 5; i++) { const x = (i - 2) * 9.4; put(plasticOf(0xb9b4a6), box(5, 4.4, 0.16), x, 2.4, D / 2 + 0.04); for (let y = 0.6; y < 4.5; y += 0.42) put(plasticOf(0x8f8b80), box(4.9, 0.05, 0.05), x, y, D / 2 + 0.13); for (const s of [-1, 1]) put(plasticOf(0xc79a26), box(0.22, 4.6, 0.3), x + s * 2.62, 2.45, D / 2 + 0.1); put(dark, box(0.9, 0.12, 0.6), x, 5.3, D / 2 + 0.35); put(lamp, box(0.7, 0.05, 0.4), x, 5.22, D / 2 + 0.38); }
    put(M.board, sign('store', 15, 2.34), 0, 6.1, D / 2 + 0.06);
  }));
  for (let x = 252; x < 416; x += 13) at(x, CURB, 329.4, 0, () => put(M.iron, lathe([[0.24, 0], [0.2, 0.3], [0.32, 0.46], [0.3, 0.56], [0, 0.58]], 12)));

  // контейнеровоз у причала: борта сгибаем по сечениям от кормы к носу
  at(SHIP.x, -1.35, SHIP.z, 0, () => {
    const N = 30, st = Array.from({ length: N + 1 }, (_, i) => -1 + i / N * 2), beam = (t, k) => SHIP.w * (1 - Math.max(0, (t - 0.72 + k * 0.4) / (0.28 + k * 0.4)) ** 2.1) * (1 - 0.1 * Math.max(0, -t - 0.8) * 5), top = t => 10.3 + 2.4 * Math.max(0, (t - 0.55) / 0.45) ** 2, X = (t, k) => t * SHIP.l - k * Math.max(0, t - 0.6) * 11;
    const band = (hex, y0, y1, k0, k1) => { const p = [], u = [], I = []; for (const s of [-1, 1]) { const v = p.length / 3; st.forEach(t => { for (const [y, k] of [[y0(t), k0], [y1(t), k1]]) { p.push(X(t, k), y, s * Math.max(0.05, beam(t, k))); u.push(t * SHIP.l, y); } }); for (let i = 0; i < N; i++) { const a = v + i * 2; if (s > 0) I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } put(paintOf(hex), geoOf(p, null, u, I)); };
    band(0x7c2018, () => -2, () => 1.6, 1, 0.75); band(0xd9d5ca, () => 1.6, () => 1.95, 0.75, 0.72); band(0x14263d, () => 1.95, top, 0.72, 0); band(0xd9d5ca, t => top(t), t => top(t) + 0.9, 0, 0);
    const deck = []; for (const t of st) deck.push(new THREE.Vector2(X(t, 0), beam(t, 0))); for (const t of [...st].reverse()) deck.push(new THREE.Vector2(X(t, 0), -beam(t, 0))); put(paintOf(0x6a3a30), new THREE.ShapeGeometry(new THREE.Shape(deck)).rotateX(-PI / 2), 0, 10.2, 0); put(paintOf(0x14263d), box(0.3, 11, SHIP.w * 1.6), -SHIP.l + 0.1, 5.2, 0);
    const r = rng(29), lit = glowOf(0xffd08a, 1.7), white = paintOf(0xe4e1d8); for (let i = 0; i < 5; i++) { const W = 12 - i * 0.7; put(white, box(W, 2.8, 17.5), -48, 11.7 + i * 2.8, 0); for (const s of [-1, 1]) for (let k = 0; k < 6; k++) if (r() < 0.75) put(lit, box(0.9, 0.7, 0.05), -48 + (k - 2.5) * 1.8, 12 + i * 2.8, s * 8.78); for (let k = 0; k < 8; k++) if (r() < 0.6) put(lit, box(0.05, 0.7, 0.9), -48 + W / 2 + 0.03, 12 + i * 2.8, (k - 3.5) * 2); }
    put(white, box(6, 2.6, 22), -46, 26, 0); put(lit, box(0.05, 1.1, 20), -42.96, 26.3, 0); put(white, box(6.8, 0.25, 22.6), -46, 27.4, 0); put(paintOf(0xd4581a), box(4.6, 6, 5), -56.5, 25, 0); put(dark, box(4.7, 1.2, 5.1), -56.5, 28.4, 0); rod(white, [-46, 27.4, 0], [-46, 36, 0], 0.25, 0.1); put(red, box(0.5, 0.5, 0.5), -46, 36.2, 0); put(white, box(0.4, 0.3, 4.2), -46, 33, 0, 0, 0.5);
    for (let b = 0; b < 7; b++) for (let c = 0; c < 7; c++) for (let h = 0, n = 1 + (r() * 3 | 0); h < n; h++) put(corrOf(CC[r() * 7 | 0]), box(12.1, 2.5, 2.4), -33 + b * 12.7, 11.6 + h * 2.6, (c - 3) * 2.62); rod(white, [57, 12, 0], [57, 21, 0], 0.2, 0.08); put(lamp, box(0.4, 0.4, 0.4), 57, 21.1, 0);
  });
}

// ---------------- аэродром ----------------
function jet() {
  const w = paintOf(0xe6e4de), c = paintOf(0xb52a1c), d = plasticOf(0x15181b), g = paintOf(0x9da2a6), Y = 4.25;
  put(w, lathe([[0, -18.5], [0.45, -18.2], [1.15, -14.5], [1.8, -9.5], [1.95, -5], [1.95, 9], [1.82, 12.6], [1.42, 15.6], [0.82, 17.6], [0.3, 18.3], [0, 18.4]], 22).rotateX(PI / 2), 0, Y, 0); for (const s of [-1, 1]) {
    put(g, hexa([[s * 1.2, Y - 1.35, 5.4], [s * 17, Y + 0.5, -4.6], [s * 17, Y + 0.5, -6.5], [s * 1.2, Y - 1.35, -3.4], [s * 1.2, Y - 0.75, 5.0], [s * 17, Y + 0.65, -4.7], [s * 17, Y + 0.6, -6.5], [s * 1.2, Y - 0.95, -3.4]])); put(c, hexa([[s * 16.9, Y + 0.5, -4.8], [s * 17.1, Y + 0.5, -4.9], [s * 17.2, Y + 0.5, -6.6], [s * 17, Y + 0.5, -6.6], [s * 17.2, Y + 2.1, -6.1], [s * 17.35, Y + 2.1, -6.1], [s * 17.4, Y + 2.1, -6.9], [s * 17.25, Y + 2.1, -6.9]]));
    put(g, hexa([[s * 0.5, Y + 0.7, -13.4], [s * 6.4, Y + 1.1, -16.2], [s * 6.4, Y + 1.1, -17.6], [s * 0.5, Y + 0.7, -17], [s * 0.5, Y + 1, -13.5], [s * 6.4, Y + 1.2, -16.2], [s * 6.4, Y + 1.2, -17.6], [s * 0.5, Y + 0.9, -17]]));
    at(s * 5.6, 1.95, 1.6, 0, () => { put(w, lathe([[0.62, -2], [0.86, -1.2], [1.05, 0.6], [1.02, 1.7], [0.9, 1.95], [0.78, 1.8], [0.74, 1]], 18).rotateX(PI / 2)); put(d, cyl(0.8, 0.8, 0.06, 18), 0, 0, 1.2, PI / 2); put(g, cyl(0.1, 0.42, 0.9, 12), 0, 0, 1.4, PI / 2); put(d, cyl(0.3, 0.6, 0.9, 12), 0, 0, -2.2, -PI / 2); put(w, box(0.3, 1.2, 2.6), 0, 1.4, -0.4); });
    for (let z = -11; z < 13; z += 1.15) put(glowOf(0xffd9a8, 0.9), box(0.05, 0.36, 0.26), s * 1.94, Y + 0.42, z); put(glowOf(s > 0 ? 0xff2a18 : 0x20ff60, 9), box(0.2, 0.14, 0.3), s * 17, Y + 0.75, -4.8);
    at(s * 2.6, 0, -2, 0, () => { rod(g, [0, 0.5, 0], [-s * 0.4, 3.1, 0], 0.14); for (const x of [-0.3, 0.3]) put(d, cyl(0.52, 0.52, 0.32, 14), x, 0.52, 0, 0, 0, PI / 2); });
  }
  put(c, hexa([[-0.16, Y + 1.5, -11.6], [0.16, Y + 1.5, -11.6], [0.16, Y + 1.1, -17.4], [-0.16, Y + 1.1, -17.4], [-0.07, Y + 8, -16.6], [0.07, Y + 8, -16.6], [0.07, Y + 8, -18.9], [-0.07, Y + 8, -18.9]])); put(paintOf(0xe6e4de), box(0.4, 0.9, 3.4), 0, Y + 5, -16.3, 0.55);
  for (const s of [-1, 1]) { put(d, box(0.9, 0.5, 0.08), s * 0.52, Y + 0.95, 16.05, -0.85, s * 0.5); put(d, box(0.6, 0.46, 0.08), s * 1.2, Y + 0.85, 15.3, -0.35, s * 1.1); } at(0, 0, 13, 0, () => { rod(g, [0, 0.4, 0], [0, 2.8, 0], 0.11); for (const x of [-0.22, 0.22]) put(d, cyl(0.38, 0.38, 0.22, 12), x, 0.38, 0, 0, 0, PI / 2); });
  put(glowOf(0xff2010, 9, M.blink), box(0.24, 0.2, 0.3), 0, Y + 2.02, 1); put(glowOf(0xffffff, 6), box(0.14, 0.14, 0.2), 0, Y + 0.2, -18.5);
}
function prop(hex) {
  const w = paintOf(0xe6e4de), c = paintOf(hex), d = plasticOf(0x15181b); put(w, lathe([[0, -3.9], [0.14, -3.8], [0.34, -2.2], [0.62, -0.2], [0.64, 1.6], [0.52, 2.8], [0.24, 3.2], [0, 3.25]], 14).rotateX(PI / 2), 0, 1.35, 0); put(c, box(1.3, 0.12, 6), 0, 1.35, -0.3); put(M.glass, box(1.1, 0.62, 2.1), 0, 1.96, 0.7); put(d, box(0.9, 0.5, 1.9), 0, 1.86, 0.7);
  put(c, box(10.8, 0.15, 1.5, 0.05), 0, 2.34, 0.9); for (const s of [-1, 1]) { rod(w, [s * 0.5, 1.1, 0.9], [s * 3, 2.3, 0.9], 0.035); put(d, cyl(0.24, 0.24, 0.14, 12), s * 1.05, 0.24, 0.5, 0, 0, PI / 2); rod(w, [s * 0.3, 0.9, 0.5], [s * 1.05, 0.26, 0.5], 0.05); put(glowOf(s > 0 ? 0xff2a18 : 0x20ff60, 6), box(0.12, 0.08, 0.16), s * 5.42, 2.36, 1.1); }
  put(c, box(3.3, 0.07, 0.85), 0, 1.5, -3.3); put(c, hexa([[-0.05, 1.4, -2.7], [0.05, 1.4, -2.7], [0.05, 1.4, -3.9], [-0.05, 1.4, -3.9], [-0.03, 2.75, -3.4], [0.03, 2.75, -3.4], [0.03, 2.75, -4.1], [-0.03, 2.75, -4.1]])); put(d, box(1.95, 0.13, 0.05), 0, 1.35, 3.3, 0, 0, 0.5); put(M.steel, cyl(0.02, 0.16, 0.3, 10), 0, 1.35, 3.4, PI / 2); put(d, cyl(0.2, 0.2, 0.12, 12), 0, 0.2, 2.6, 0, 0, PI / 2); rod(w, [0, 1, 2.5], [0, 0.22, 2.6], 0.045);
}
function airfield() {
  PLANES.forEach((p, i) => at(p.x, 0, p.z, p.a, () => p.jet ? jet() : prop(i & 1 ? 0x1f5f9a : 0xd4881a)));
  const dark = paintOf(0x2a2f34), lamp = glowOf(0xfff0d0, 6);
  HANGARS.forEach((h, k) => at(h.x, curbH(h.x, h.z), h.z, 0, () => {                          // арочный ангар: ворота смотрят на стоянку, то есть на север
    const n = 22, shell = (R, H, z0, z1, flip) => { const p = [], u = [], I = []; for (let i = 0; i <= n; i++) { const a = i / n * PI; for (const z of [z0, z1]) { p.push(Math.cos(a) * R, Math.sin(a) * H, z); u.push(z, a * 13); } } for (let i = 0; i < n; i++) { const a = i * 2; if (flip) I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } return geoOf(p, null, u, I); };
    const gable = (z, s) => { const p = [0, 0, z], u = [0, 0], I = []; for (let i = 0; i <= n; i++) { const a = i / n * PI; p.push(Math.cos(a) * h.w, Math.sin(a) * 9.4, z); u.push(Math.cos(a) * h.w, Math.sin(a) * 9.4); if (i) I.push(...(s > 0 ? [0, i, i + 1] : [0, i + 1, i])); } return geoOf(p, null, u, I); };
    const body = corrOf([0x9aa7ad, 0xa39a86, 0x8d9a8c, 0xa8a4a0][k]); put(body, shell(h.w, 9.4, -h.d, h.d, true)); put(body, gable(h.d, 1)); put(body, gable(-h.d, -1)); put(dark, shell(h.w + 0.25, 9.65, -h.d - 0.3, -h.d + 0.5, true)); put(dark, shell(h.w + 0.25, 9.65, h.d - 0.5, h.d + 0.3, true));
    for (let i = 0; i < 4; i++) { put(corrOf(0x35536b), box(5.5, 6, 0.2), (i - 1.5) * 5.6, 3, -h.d - 0.16 - (i & 1) * 0.14); put(dark, box(0.12, 6, 0.26), (i - 1.5) * 5.6 + 2.75, 3, -h.d - 0.24); } put(dark, box(24, 0.35, 0.5), 0, 6.15, -h.d - 0.3); put(glowOf(0xffd9a0, 0.8), box(15, 0.7, 0.06), 0, 7.35, -h.d - 0.05); for (let i = -7; i < 8; i += 2) put(dark, box(0.1, 0.8, 0.1), i, 7.35, -h.d - 0.08);
    at(0, 0, -h.d - 0.5, PI, () => { put(M.board, sign('n' + (k + 1), 2.2, 2.2), 11, 4.4, -0.42); }); for (const x of [-9, 0, 9]) { rod(dark, [x, 6.6, -h.d - 0.1], [x, 7, -h.d - 0.9], 0.04); put(lamp, box(0.5, 0.08, 0.3), x, 6.95, -h.d - 0.95); }
    for (let z = -h.d + 4; z < h.d; z += 6) for (const s of [-1, 1]) put(dark, box(0.2, 1.4, 0.2), s * (h.w - 0.2), 0.7, z);
  }));
  at((HANGARS[2].x + HANGARS[3].x) / 2, 0, HANGARS[2].z - HANGARS[2].d - 0.32, PI, () => { put(M.board, sign('hangar', 13, 2), 0, 8.3, 0); for (const x of [-6, 6]) rod(dark, [x, 6.4, -0.1], [x, 9, -0.1], 0.08); });
  // вышка: стакан с наклонными стёклами, внутри свет
  at(104, curbH(104, -259), -259, 0, () => {
    put(M.concrete, box(6.8, 19, 6.8), 0, 9.5, 0); for (const s of [-1, 1]) { put(M.dark, box(1.1, 16, 0.1), 0, 10, s * 3.44); put(glowOf(0xffd9a0, 0.7), box(0.7, 0.9, 0.06), 0, 6 + s * 2.4, 3.52); put(glowOf(0xffd9a0, 0.7), box(0.7, 0.9, 0.06), 0, 14 + s * 2, -3.52); }
    put(M.concrete, cyl(4.9, 4, 0.9, 8), 0, 19.4, 0); put(M.iron, cyl(5.6, 5.6, 0.14, 8), 0, 19.9, 0); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, b = (i + 1) / 8 * TAU, P = (q, r, y) => [Math.sin(q) * r, y, Math.cos(q) * r]; rod(M.iron, P(a, 5.5, 20.9), P(b, 5.5, 20.9), 0.04); rod(M.iron, P(a, 5.5, 19.9), P(a, 5.5, 20.9), 0.04); rod(dark, P(a, 3.9, 20), P(a, 4.6, 23), 0.1); }
    put(M.glass, cyl(4.6, 3.9, 3, 8, 1, true), 0, 21.5, 0); put(plasticOf(0x1a1d20), cyl(3.4, 3.4, 1.1, 8), 0, 20.5, 0); put(glowOf(0x9fd0ff, 0.9), box(3.6, 0.5, 0.1), 0, 21.3, 2.6); put(glowOf(0xffdcae, 1.6), cyl(2, 2, 0.08, 8), 0, 22.86, 0); put(dark, cyl(5.2, 5.2, 0.4, 8), 0, 23.2, 0); rod(M.steel, [1, 23.4, 0], [1, 28.5, 0], 0.07); rod(M.steel, [-1.4, 23.4, 1], [-1.4, 26.4, 1], 0.05); put(glowOf(0xff2010, 12, M.blink), box(0.4, 0.4, 0.4), 1, 28.7, 0); put(M.steel, box(3.4, 0.5, 0.3), -0.6, 24.6, -1.6, 0, 0.6);
  });
  // огни: белые вдоль полосы, зелёные и красные у торцов, синие вдоль стоянки
  const bulb = (m, x, z) => { put(dark, box(0.14, 0.24, 0.14), x, 0.12, z); put(m, box(0.24, 0.16, 0.24), x, 0.3, z); }, white = glowOf(0xfff2d8, 9), blue = glowOf(0x2a5cff, 9);
  for (let x = -400; x <= 400; x += 25) for (const s of [-1, 1]) if (roadD(x, -352 + s * 18.9) > 0.3) bulb(white, x, -352 + s * 18.9); for (const e of [-1, 1]) for (let i = -8; i <= 8; i++) { const a = e * PI / 2 + i * 0.16; bulb(glowOf(e < 0 ? 0x30ff70 : 0xff2a18, 9), e * 400 + Math.sin(a) * 18.8, -352 + Math.cos(a) * 18.8); }
  for (const l of contours(0.7, 0.2)) resample([...l, l[0]], 11).forEach(p => { if (AREAS.some(a => a.o === APRON && a.f(p.x, p.z) < 2) && p.z > -333) bulb(blue, p.x, p.z); });
  at(152, curbH(152, -324), -324, 0.7, () => { rod(M.steel, [0, 0, 0], [0, 5.4, 0], 0.06); for (let i = 0; i < 5; i++) put(plasticOf(i & 1 ? 0xf0ece2 : 0xd4401a), cyl(0.42 - i * 0.05, 0.37 - i * 0.05, 0.5, 12, 1, true), 0, 5.25 - i * 0.05, 0.35 + i * 0.5, -PI / 2 - 0.08); });
}

// ---------------- автодром и серпантин ----------------
function racing(solid) {
  const track = road('track'), red = plasticOf(0xb8261a), white = plasticOf(0xdedad0), black = plasticOf(0x17181a), stacks = [[], []];
  for (const l of contours(0, 0.05)) { const S = resample([...l, l[0]], 1.2); S.forEach((p, i) => { if (Math.abs(roadDist(track, p.x, p.z)) < 0.8) put(i & 1 ? red : white, box(0.95, 0.05, 1.22), p.x - p.tz * 0.5, 0.018, p.z + p.tx * 0.5, 0, Math.atan2(p.tx, p.tz)); }); }      // поребрик лежит на асфальте у самого края
  const T = resample(track.pts, 1.05), n = T.length; T.forEach((p, i) => {               // шины стоят снаружи крутых поворотов
    const a = T[(i + n - 5) % n], b = T[(i + 5) % n], k = (a.tx * b.tz - a.tz * b.tx) / 10.5; if (Math.abs(k) < 0.026) return; const s = k > 0 ? 1 : -1, x = p.x + p.tz * s * (track.hw + 2.1), z = p.z - p.tx * s * (track.hw + 2.1); if (roadD(x, z) < 1.2) return; const l = stacks[(i / 4 | 0) & 1]; if (stacks.some(q => q.some(t => Math.hypot(t[0] - x, t[2] - z) < 0.72))) return; l.push([x, curbH(x, z), z, i, 1]); solid(x, 0.7, z, 0.36, 0.7, 0.36);
  });
  stacks.forEach((l, k) => { if (l.length) instances(assemble(() => { for (let i = 0; i < 4; i++) put(i === 1 + k ? white : black, lathe([[0.18, -0.12], [0.3, -0.13], [0.36, -0.07], [0.36, 0.07], [0.3, 0.13], [0.18, 0.12]], 12), 0, 0.13 + i * 0.265, 0); }), l, { prop: true, far: 150 }); });
  // трибуна: шесть рядов под навесом, лицом к стартовой прямой
  at(STAND.x, curbH(STAND.x, STAND.z), STAND.z, 0, () => {
    const L = STAND.hz * 2; for (let i = 0; i < 6; i++) { put(M.concrete, box(1.6, 0.8 + i * 0.7, L, 0, 3), 4.6 - i * 1.6, (0.8 + i * 0.7) / 2, 0); for (let k = 0; k < 52; k++) if (k % 13) put(plasticOf([0xb8261a, 0xdedad0, 0x1f4e86, 0xdedad0][k / 13 | 0]), box(0.42, 0.42, 1.05), 4.5 - i * 1.6, 1 + i * 0.7, (k - 26) * 1.29); }
    for (let z = -L / 2 + 1; z < L / 2; z += 11) { rod(M.dark, [-4.9, 0, z], [-4.9, 9, z], 0.14); rod(M.dark, [-4.9, 7, z], [2.6, 9.6, z], 0.09); rod(M.dark, [-4.9, 9, z], [4.8, 9.9, z], 0.12); } put(corrOf(0xb8261a), box(10.6, 0.12, L + 1), 0, 9.75, 0, 0, 0, 0.09); for (let z = -30; z < 31; z += 12) put(glowOf(0xfff0d0, 5), box(0.5, 0.08, 1.2), 1.5, 9.62, z);
    at(5.45, 9.95, 0, PI / 2, () => { put(M.board, sign('start', 24, 3), 0, 1.2, 0.04); put(M.dark, box(24.4, 3.3, 0.2), 0, 1.2, -0.1); });
  });
  at(GANTRY.x, 0, GANTRY.z, 0, () => {                        // арка на старте
    for (const s of [-1, 1]) { put(M.dark, box(0.55, 7.4, 0.55), s * GANTRY.w, 3.7, 0); for (const z of [-0.5, 0.5]) for (const y of [6.2, 8]) put(M.dark, box(GANTRY.w * 2 + 0.6, 0.12, 0.12), 0, y, z); at(0, 7.1, s * 0.62, s > 0 ? 0 : PI, () => put(M.board, sign('start', 13.5, 1.69))); }
    for (let x = -8; x < 8.1; x += 1.6) for (const z of [-0.5, 0.5]) rod(M.dark, [x, 6.2, z], [x + 0.8, 8, z], 0.03); for (let i = 0; i < 5; i++) for (const z of [-0.66, 0.66]) { put(black, box(0.5, 0.5, 0.2), (i - 2) * 0.75, 5.8, z); put(glowOf(i < 4 ? 0xff2010 : 0x20ff60, 7), cyl(0.17, 0.17, 0.06, 12), (i - 2) * 0.75, 5.8, z * 1.16, PI / 2); }
  });
  // серпантин: отбойник только снаружи крутых поворотов, на прямых можно вылететь в траву
  const pass = road('pass'), S = resample(pass.pts, 2); for (const side of [-1, 1]) {
    let run = []; const flush = () => { if (run.length > 4) { const l = side > 0 ? run : [...run].reverse(); put(M.steel, sweep(l, [[0, 0.4], [0.07, 0.48], [0, 0.56], [0.07, 0.64], [0, 0.72], [-0.03, 0.72], [-0.03, 0.4]], { tile: 1.5 })); l.forEach(([x, z], i) => { if (i % 2 === 0) put(M.dark, box(0.1, 0.8, 0.14), x, 0.38, z); if (!i) return; const [a, b] = l[i - 1], w = Math.hypot(x - a, z - b); solid((x + a) / 2, 0.75, (z + b) / 2, w / 2 + 0.05, 0.75, 0.09, -Math.atan2(z - b, x - a)); }); } run = []; };
    S.forEach((p, i) => { const a = S[Math.max(0, i - 4)], b = S[Math.min(S.length - 1, i + 4)], k = (a.tx * b.tz - a.tz * b.tx) / 16, x = p.x + p.tz * side * (pass.hw + 0.9), z = p.z - p.tx * side * (pass.hw + 0.9); if (k * side > 0.011 && roadD(x, z) > 0.5) run.push([x, z]); else flush(); }); flush();
  }
}

// ---------------- телебашня ----------------
function tower() {
  at(TOWER.x, 0, TOWER.z, 0.4, () => {
    const steel = paintOf(0xd9d5ca), red = paintOf(0xb5281a), blink = glowOf(0xff2010, 26, M.blink); const S = [[8.4, 0], [7.6, 3], [6.2, 8], [5, 14], [4.2, 21], [3.6, 30], [3.2, 44], [2.9, 58], [2.7, 75], [2.5, 92]]; for (let i = 0; i < S.length - 1; i++) put(M.concrete, tiled(lathe([S[i], S[i + 1]], 24), Math.max(4, Math.round(S[i][0] * 1.7)), (S[i + 1][1] - S[i][1]) / 4)); for (let y = 6; y < 90; y += 6) { let i = 0; while (S[i + 1][1] < y) i++; const t = (y - S[i][1]) / (S[i + 1][1] - S[i][1]), w = S[i][0] + (S[i + 1][0] - S[i][0]) * t; put(M.dark, cyl(w + 0.03, w + 0.03, 0.07, 24, 1, true), 0, y, 0); } put(M.concrete, box(15, 2.6, 15), 0, 1.3, 0); put(M.dark, box(3, 2.4, 0.2), 0, 1.4, 7.55);
    put(steel, lathe([[2.5, 90], [6, 94.4], [6.8, 95.2], [6.8, 97.2], [6.5, 97.3], [6.5, 100], [6.8, 100.1], [6.6, 101], [4.6, 103.6], [2.1, 104.6], [1.7, 107]], 28)); put(glowOf(0xffcf8a, 1.9), cyl(6.56, 6.56, 1.7, 28, 1, true), 0, 98.7, 0); for (let i = 0; i < 28; i++) { const a = i / 28 * TAU; put(M.dark, box(0.14, 1.9, 0.14), Math.sin(a) * 6.6, 98.7, Math.cos(a) * 6.6); }
    for (let i = 0; i < 6; i++) put(i & 1 ? steel : red, cyl(1.15 - i * 0.17, 1.3 - i * 0.17, 7.4, 10), 0, 110.7 + i * 7.4, 0); for (const y of [36, 50, 64, 78, 88]) put(glowOf(0x2ab8ff, 3.4), cyl(2.62 + (92 - y) * 0.017, 2.62 + (92 - y) * 0.017, 0.5, 24, 1, true), 0, y, 0); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + 0.4; rod(glowOf(0xff3a9a, 3), [Math.sin(a) * 3.75, 30, Math.cos(a) * 3.75], [Math.sin(a) * 2.62, 91, Math.cos(a) * 2.62], 0.1, 0.1, 4, true); }
    for (const [y, r] of [[151.6, 0], [129, 1], [105, 2.2]]) for (let i = 0; i < (r ? 3 : 1); i++) { const a = i / 3 * TAU; put(blink, box(0.9, 0.9, 0.9), Math.sin(a) * r, y, Math.cos(a) * r); }
  });
}

// ---------------- тоннель сквозь холм ----------------
function tunnel(solid) {
  const { x: X, z0, z1, w, h } = TUNNEL, C = w + 1.3, L = z1 - z0, mid = (z0 + z1) / 2, xs = [], zs = []; for (let i = 0; i < 9; i++) xs.push(HILL.x - HILL.rx - 1 + (X - C - HILL.x + HILL.rx + 1) * i / 8); xs.push(X - 5, X + 5); for (let i = 0; i < 9; i++) xs.push(X + C + (HILL.x + HILL.rx + 1 - X - C) * i / 8);
  const Z0 = HILL.z - HILL.rz - 1, Z1 = HILL.z + HILL.rz + 1; for (let i = 0; i < 5; i++) zs.push(Z0 + (z0 - Z0) * i / 5); for (let i = 0; i <= 22; i++) zs.push(z0 + L * i / 22); for (let i = 1; i <= 5; i++) zs.push(z1 + (Z1 - z1) * i / 5);
  const r = rng(12), p = [], u = [], I = [], W = xs.length; for (const z of zs) for (const x of xs) { const y = hillY(x, z); p.push(x, y ? y + (y > 4 ? (r() - 0.5) * 0.5 : 0) : -0.1, z); u.push(x, z); } for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < W - 1; i++) { const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2; if (Math.abs(cx - X) < C && (cz < z0 || cz > z1)) continue; const a = j * W + i; I.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
  const hill = geoOf(p, null, u, I); M.grass.userData.cast = false; put(M.grass, hill); put(M.concrete, box(C * 2, 0.5, L, 0, 4), X, h + 0.95, mid);      // крыша из бетона: она и отбрасывает тень
  const tile = plasticOf(0xcfcabd), stripe = plasticOf(0xb8261a), warm = glowOf(0xffd9a0, 7);
  for (const s of [-1, 1]) {
    put(M.concrete, box(1.2, h + 0.8, L, 0, 4), X + s * (w + 0.6), h / 2 + 0.4, mid); put(tile, box(0.08, 2.3, L), X + s * (w - 0.03), 1.75, mid); for (let z = z0 + 3; z < z1; z += 3) put(M.dark, box(0.1, 2.3, 0.05), X + s * (w - 0.03), 1.75, z); put(stripe, box(0.1, 0.2, L), X + s * (w - 0.04), 3.02, mid); put(M.dark, box(0.3, 0.12, L), X + s * (w - 0.3), h - 0.5, mid); for (let z = z0 + 6; z < z1; z += 5.5) put(warm, box(0.34, 0.09, 1.7), X + s * 4.5, h - 0.08, z); for (let z = z0 + 14; z < z1; z += 28) put(glowOf(0x20ff70, 2.4), box(0.06, 0.34, 0.9), X + s * (w - 0.1), 2.6, z);
    put(M.stone, box(0.5, 0.3, L), X + s * (w - 0.1), 0.15, mid);
    for (const [a, b] of [[z1, Z1], [Z0, z0]]) {              // выемка перед порталом: подпорные стенки вровень со склоном
      const n = 10, q = [], v = [], J = []; for (let i = 0; i <= n; i++) { const z = a + (b - a) * i / n, y = Math.max(0.25, hillY(X + s * C, z) + 0.3); q.push(X + s * C, 0, z, X + s * C, y, z, X + s * (C + 0.6), y, z); v.push(z, 0, z, y, z, y + 0.6); } for (let i = 0; i < n; i++) for (const k of [0, 1]) { const e = i * 3 + k; J.push(...(s < 0 ? [e, e + 1, e + 3, e + 1, e + 4, e + 3] : [e, e + 3, e + 1, e + 1, e + 3, e + 4])); } put(M.stone, geoOf(q, null, v, J)); solid(X + s * (C + 0.5), 2, (a + b) / 2, 0.5, 2.2, Math.abs(b - a) / 2);
    }
  }
  for (const [z, s] of [[z1, 1], [z0, -1]]) at(X, 0, z, s > 0 ? 0 : PI, () => {
    const T = HILL.h + 1.5; for (const k of [-1, 1]) put(M.concrete, box(1.5, T, 0.9, 0, 3), k * (w + 0.75), T / 2, 0); put(M.concrete, box(C * 2 + 0.4, T - h, 0.9, 0, 3), 0, h + (T - h) / 2, 0); put(M.stone, box(C * 2 + 1, 0.35, 1.4), 0, T + 0.1, 0); put(M.board, sign('tun', 9, 2.8), 0, h + 2.7, 0.48); const g = glowOf(0xff9a3a, 5); for (const k of [-1, 1]) put(g, box(0.14, h, 0.1), k * (w + 0.12), h / 2, 0.5); put(g, box(w * 2 + 0.4, 0.14, 0.1), 0, h + 0.1, 0.5);
  });
  // подножие холма обложено камнем: наверх на машине не заехать
  const foot = s => { const l = []; for (let i = 0; i <= 40; i++) { const a = (i / 40 - 0.5) * PI, c = Math.cos(a) * s, n = Math.sin(a); let lo = 0, hi = 2; for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (Math.abs(m * c) ** 2.4 + Math.abs(m * n) ** 5 < 0.97) lo = m; else hi = m; } const x = HILL.x + lo * c * HILL.rx, z = HILL.z + lo * n * HILL.rz; if ((x - X) * s > C + 0.4) l.push([x, z]); } return l; };
  for (const s of [-1, 1]) { const l = foot(s), q = s > 0 ? [...l].reverse() : l; put(M.stone, sweep(q, [[0, -0.1], [0, 1.1], [-0.55, 1.1], [-0.55, 0.6]], { tile: 1.6 })); q.forEach(([x, z], i) => { if (!i) return; const [a, b] = q[i - 1]; solid((x + a) / 2, 1.2, (z + b) / 2, Math.hypot(x - a, z - b) / 2 + 0.1, 1.3, 0.3, -Math.atan2(z - b, x - a)); }); }
}

// ---------------- пирс и колесо обозрения ----------------
export const wheel = { group: null, cabins: null, m: new THREE.Matrix4() };
function pier() {
  const { x, z, r, y } = WHEEL, w = paintOf(0xe4e1d8), c = paintOf(0xb5281a), n = 20;
  at(x, CURB, z, 0, () => {
    for (const s of [-1, 1]) { for (const k of [-1, 1]) { rod(w, [k * 9, 0, s * 7.5], [k * 0.5, y, s * 3], 0.55, 0.38, 10); rod(c, [k * 6.2, y * 0.33, s * 6.05], [0, y * 0.62, s * 4.6], 0.14); } put(w, box(12.6, 0.4, 0.4), 0, y * 0.33, s * 6.05); put(M.concrete, box(19, 1.4, 2, 0, 3), 0, 0.7, s * 7.5); } put(M.steel, cyl(0.8, 0.8, 7.4, 16), 0, y, 0, PI / 2);
    put(M.wood, box(10, 0.4, 8, 0, 1), 0, 0.3, 0); at(-22, 0, -13, 0.5, () => { put(plasticOf(0xb5281a), box(3, 2.4, 2.4), 0, 1.2, 0); put(plasticOf(0xdedad0), box(3.6, 0.3, 3), 0, 2.55, 0); put(glowOf(0xffd9a0, 2.4), box(1.8, 0.9, 0.06), 0, 1.55, 1.22); });
    // гирлянды между столбами пирса и арка с надписью у входа
    const pts = [[-30, -30], [-30, 24], [30, 24], [30, -30]]; for (let i = 0; i < 3; i++) { const [a, b] = pts[i], [d, e] = pts[i + 1], N = 26; for (let k = 0; k <= N; k++) { const t = k / N, sag = Math.sin(t * 3 % 1 * PI) * 0.8; put(glowOf([0xffb060, 0xff5a7a, 0x5ac8ff, 0xffe08a][k & 3], 5), box(0.16, 0.2, 0.16), a + (d - a) * t, 4.6 - sag, b + (e - b) * t); } for (let k = 0; k <= 3; k++) rod(M.iron, [a + (d - a) * k / 3, 0, b + (e - b) * k / 3], [a + (d - a) * k / 3, 4.7, b + (e - b) * k / 3], 0.07); }
    at(0, 0, -31, PI, () => { for (const s of [-1, 1]) rod(M.dark, [s * 9, 0, 0], [s * 9, 7.6, 0], 0.22, 0.16, 10); put(M.dark, box(18.6, 0.3, 0.3), 0, 7.5, 0); put(M.board, sign('pier', 6.4, 2.4), 0, 6.6, 0.2); put(M.dark, box(6.8, 2.7, 0.2), 0, 6.6, 0.06); for (let i = 0; i < 25; i++) put(glowOf(0xffc070, 5), box(0.18, 0.18, 0.18), (i - 12) * 0.74, 7.85 + Math.cos((i - 12) / 12 * 1.57) * 0.9, 0); });
  });
  // вращается только само колесо; лампочки на спицах горят бегущим узором
  const g = wheel.group = new THREE.Group(); g.position.set(x, y + CURB, z); const show = glowMat('float a = atan(vL.y, vL.x), r = length(vL.xy) / 27.0; vec3 h = 0.55 + 0.45 * cos(6.2832 * (r * 0.8 - uTime * 0.16 + vec3(0.0, 0.33, 0.6)) + 3.0 * a * floor(mod(uTime * 0.1, 3.0))); c *= h * (0.55 + 0.45 * step(0.35, fract(r * 9.0 - uTime * 0.9)));');
  const parts = assemble(() => {
    for (const s of [-1.5, 1.5]) { put(w, new THREE.TorusGeometry(r, 0.2, 6, 60), 0, 0, s); put(w, new THREE.TorusGeometry(r * 0.72, 0.12, 5, 48), 0, 0, s); for (let i = 0; i < n; i++) { const a = i / n * TAU, C = Math.cos(a), S = Math.sin(a); rod(w, [C * 0.8, S * 0.8, s], [C * r, S * r, s], 0.09, 0.07, 5, true); rod(glowOf(0xffffff, 5, show), [C * 1.4, S * 1.4, s * 1.1], [C * (r - 0.3), S * (r - 0.3), s * 1.1], 0.1, 0.1, 4, true); } put(glowOf(0xffffff, 5, show), new THREE.TorusGeometry(r + 0.24, 0.1, 4, 72), 0, 0, s); }
    for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * TAU; rod(w, [Math.cos(a) * r, Math.sin(a) * r, -1.5], [Math.cos(a) * r, Math.sin(a) * r, 1.5], 0.09); }
  });
  for (const [geo, mat] of parts) { const m = new THREE.Mesh(geo, mat); m.layers.set(mat.userData.layer || 0); m.receiveShadow = true; g.add(m); } scene.add(g);
  const cab = assemble(() => { put(paintOf(0xffffff), lathe([[0, -2.2], [0.8, -2.15], [1.05, -1.5], [1.05, -1.1]], 12)); put(paintOf(0xffffff), lathe([[1.1, -0.2], [0.7, 0.1], [0, 0.2]], 12)); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + 0.4; rod(M.steel, [Math.sin(a) * 0.98, -1.2, Math.cos(a) * 0.98], [Math.sin(a) * 0.98, -0.1, Math.cos(a) * 0.98], 0.04); } });
  const col = [0xb5281a, 0x1f5f9a, 0xc79a26, 0x2f6b4a].map(q => new THREE.Color(q)); wheel.cabins = cab.map(([geo, mat]) => { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.receiveShadow = true; if (mat === M.paint) for (let i = 0; i < n; i++) m.setColorAt(i, col[i & 3]); scene.add(m); return m; }); turnWheel(0);
}
// Кабины висят отвесно: вращается место, но не сама кабина
export function turnWheel(t) { const { x, z, r, y } = WHEEL, a0 = t * 0.045, g = wheel; if (!g.group) return; g.group.rotation.z = a0; for (let i = 0, n = g.cabins[0].count; i < n; i++) { const a = a0 + (i + 0.5) / n * TAU; g.m.makeTranslation(x + Math.cos(a) * r, y + CURB + Math.sin(a) * r, z); for (const m of g.cabins) m.setMatrixAt(i, g.m); } for (const m of g.cabins) m.instanceMatrix.needsUpdate = true; }

// ---------------- ограда, указатели, мост ----------------
function edges(solid) {
  const post = paintOf(0x3b4146), sheet = [0x5d7466, 0x6a7278].map(corrOf); for (const l of contours(11, 0.3)) if (isOuter(l)) { const S = resample([...l, l[0]], 3); S.forEach((p, i) => { const q = S[(i + 1) % S.length], x = (p.x + q.x) / 2, z = (p.z + q.z) / 2, L = Math.hypot(q.x - p.x, q.z - p.z); if (L > 4 || L < 0.2 || z > 290 && z > (Math.abs(x) > 400 ? shore(x) + 1 : Math.min(shore(x), 347) - 14) || solidAt(p.x, p.z) && solidAt(q.x, q.z) || hillY(x, z)) return; const ry = -Math.atan2(q.z - p.z, q.x - p.x), y = curbH(x, z); put(sheet[zone(x, z) === 'port' ? 1 : 0], box(L, 2, 0.06), x, y + 1.15, z, 0, ry); put(post, box(0.12, 2.4, 0.16), p.x, y + 1.2, p.z, 0, ry); solid(x, 1.7, z, L / 2 + 0.06, 1.9, 0.16, ry); }); }
  // указатели над дорогой: [дорога, метров от начала, щиты для едущих вперёд, щиты для встречных]
  const steel = paintOf(0x8d9296); for (const [id, s, fwd, back] of [['avN', 34, ['air'], ['old']], ['avS', 34, ['sea'], ['old']], ['prW', 40, ['track', 'wood'], ['old']], ['prE', 36, ['neon', 'port'], ['old']], ['s3', 40, ['port'], ['old']], ['hwE', 70, ['neon', 'port'], ['air']], ['hwE', 450, ['port'], ['neon', 'air']], ['hwW', 150, ['track', 'wood'], ['sea']], ['hwW', 500, ['air'], ['wood', 'track']], ['quay', 150, ['sea', 'port'], ['track', 'wood']], ['quay', 560, ['port'], ['sea', 'track']]]) {
    const R = road(id), p = resample(R.pts, 1).find(q => q.s >= s); if (!p) continue; const a = Math.atan2(p.tx, p.tz), W = R.hw + 1.3; at(p.x, 0, p.z, a, () => { for (const k of [-1, 1]) { put(steel, box(0.3, 7, 0.3), k * W, 3.5, 0); } put(steel, box(W * 2 + 0.3, 0.3, 0.3), 0, 6.9, 0); put(steel, box(W * 2, 0.16, 0.16), 0, 5.7, 0);
      for (const [list, k] of [[fwd, -1], [back, 1]]) list.forEach((name, i) => at(k * (R.hw * 0.5) + (list.length > 1 ? (i - 0.5) * R.hw * 0.92 : 0), 6.3, k * 0.2, k > 0 ? 0 : PI, () => { const w = list.length > 1 ? R.hw * 0.86 : Math.min(5.4, R.hw * 0.86), h = w * 0.3125; put(M.board, sign(name, w, h), 0, 0, 0.05); put(post, box(w + 0.1, h + 0.1, 0.08), 0, 0, 0); })); });
    for (const k of [-1, 1]) solid(p.x + Math.cos(a) * k * W, 3, p.z - Math.sin(a) * k * W, 0.18, 3, 0.18, a);
  }
  // вантовый мост через пролив: на него не заехать, это горизонт набережной
  const zB = 580, con = M.concrete, lampB = glowOf(0xffc27a, 7), cable = glowOf(0x4ab0ff, 0.9); put(con, box(1500, 2.2, 15, 0, 8), 0, 19, zB); for (const x of [-190, 190]) { for (const s of [-1, 1]) { put(con, box(5, 96, 3.4, 0, 6), x, 46, zB + s * 9); for (let i = 1; i < 12; i++) for (const k of [-1, 1]) rod(cable, [x, 92 - i * 2.4, zB + s * 8], [x + k * i * 15, 20.4, zB + s * 7], 0.2, 0.2, 3, true); } put(con, box(5, 3.4, 18, 0, 6), x, 90, zB); put(con, box(5, 3.4, 18, 0, 6), x, 15.6, zB); for (const s of [-1, 1]) put(glowOf(0xff2010, 30, M.blink), box(1.4, 1.4, 1.4), x, 95.4, zB + s * 9); }
  for (let x = -744; x < 750; x += 24) { if (Math.abs(x) % 72 < 24) put(con, box(4, 21, 10, 0, 6), x, 8, zB); put(lampB, box(0.7, 0.5, 0.7), x, 26, zB - 7); put(M.dark, box(0.2, 6, 0.2), x, 23, zB - 7); }
}

export function buildPlaces(solid) {
  for (const b of BLOCKS) solid(b.x, ((b.y0 || 0) + b.h) / 2, b.z, b.hx, (b.h - (b.y0 || 0)) / 2, b.hz, b.a);
  port(); airfield(); racing(solid); tower(); tunnel(solid); pier(); edges(solid);
}
