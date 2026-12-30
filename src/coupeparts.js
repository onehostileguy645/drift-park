// coupeparts.js — всё, что навешено на кузов купе: рамки и ламели решётки, начинка фар, арки, диффузор, зеркала, ручки, пороги.
// Детали садятся на ту же поверхность, что и краска, поэтому не висят в воздухе и не проваливаются внутрь
import * as THREE from 'three';
import { clamp, lerp, sstep, TAU } from './util.js';
import { smooth, thin, rows, sweep, patch, ringAt, mirrored, vec, geo } from './bodykit.js';
import { S, OUT, VIEW, FL, LIFT, hit, outline, WY, RA } from './coupe.js';

const { add, sub, unit, cross } = vec, PI = Math.PI, on = p => ({ p, n: S.normal(...p) }), from = (view, l, step = 0.03) => smooth(l, false, step).map(q => on(hit[view](...q))), sink = (l, d) => l.map(q => ({ ...q, p: add(q.p, q.n, -d) }));
// Стержень вдоль линии: w × h — ширина и толщина (толщина — вдоль нормали кузова), r — насколько скруглён
export function bar(line, w, h, { r = 0.5, lift = 0, taper, k = 10 } = {}) {
  const n = line.length; return rows(line.map((q, i) => { const t = unit(sub(line[Math.min(n - 1, i + 1)].p, line[Math.max(0, i - 1)].p)), b = unit(cross(q.n, t)), s = taper ? taper(i / (n - 1)) : 1; return Array.from({ length: k }, (_, j) => { const a = j / k * TAU, c = Math.cos(a), d = Math.sin(a), e = lerp(1, Math.min(1.35, 1 / Math.max(Math.abs(c), Math.abs(d))), 1 - r); return add(add(q.p, b, c * e * w / 2 * s), q.n, d * e * h / 2 * s + lift); }); }), { closed: true });
}
const cap = (ring, face) => { const c = [0, 1, 2].map(k => ring.reduce((s, p) => s + p[k], 0) / ring.length); return rows([ring, ring.map(() => c)], { closed: true, face }); };
const plate = (l, x, d) => new THREE.ExtrudeGeometry(new THREE.Shape(l.map(([z, y]) => new THREE.Vector2(z, y))), { depth: d, bevelEnabled: false }).rotateY(-PI / 2).translate(x + d / 2, 0, 0);      // стоячая пластина по контуру (z, y) толщиной d
// сглаженная линия через точки на кузове (место и нормаль)
function smooth3(l, step) { const c = new THREE.CatmullRomCurve3(l.map(q => new THREE.Vector3(...q.p)), false, 'centripetal'), n = Math.ceil(c.getLength() / step), at = c.getSpacedPoints(n), N = new THREE.CatmullRomCurve3(l.map(q => new THREE.Vector3(...q.n)), false, 'centripetal'); return at.map((p, i) => ({ p: p.toArray(), n: N.getPoint(c.getUtoTmapping(i / n)).normalize().toArray() })); }

// Возвращает список деталей { m — материал, g — геометрия, k — насколько точки идут за колесом, когда машину расширяют (число или функция),
// ke — то же по точкам, парами [доля ширины, доля подъёма кромки], pin — деталь не растягивается с длиной, а едет целиком вместе с сечением z = pin,
// kit — есть только у расширенной машины }. Детали левого борта повторяются справа
export function coupeParts() {
  const out = [], one = (m, g, o) => { out.push({ m, g: g.index ? g : g.setIndex([...Array(g.attributes.position.count).keys()]), ...o }); return g; }, two = (m, g, o) => { one(m, g, o); one(m, mirrored(g), o); return g; }, perRow = (R, f) => R.flatMap((r, j) => r.flatMap(p => f(j, p)));
  const edge = o => o.slim ||= thin([...outline(o), outline(o)[0]]).slice(0, -1), lipOf = (o, prof, m, both = true) => (both ? two : one)(m, sweep(edge(o), prof, { closed: true })), floor = (o, b, n, m, view = o.view) => two(m, patch(ringAt(edge(o), b, n), VIEW[view]));
  const ringOf = (o, u, v, r, n = [0, 0, 1], d = 0, k = 24) => Array.from({ length: k }, (_, i) => { const a = i / k * TAU; return add(add(add(o, u, r * Math.cos(a)), v, r * Math.sin(a)), n, d); });

  // ---- окна: чёрный молдинг и резинки ----
  lipOf(OUT.dlo, [[-0.004, -0.002], [-0.002, 0.003], [0.003, 0.005], [0.008, 0.004], [0.011, -0.001]], 'gloss');
  for (const k of ['wind', 'back']) lipOf(OUT[k], [[-0.004, -0.003], [-0.002, 0.0015], [0.003, 0.002], [0.007, -0.002]], 'dark', false);
  one('stopbar', bar(from('top', [[-0.15, -1.206], [0, -1.208], [0.15, -1.206]]), 0.013, 0.004, { r: 0.3, lift: 0.001 }));      // верхний стоп-сигнал за задним стеклом
  // ---- решётка: две «ноздри» с рамкой и сдвоенными ламелями ----
  lipOf(OUT.kidney, [[-0.003, -0.006], [-0.002, 0.006], [0.002, 0.012], [0.008, 0.0145], [0.014, 0.012], [0.0175, 0.004], [0.0185, -0.008], [0.019, -0.07]], 'gloss'); floor(OUT.kidney, 0.018, -0.068, 'mesh');
  const span = (o, y) => { const L = o.L, x = []; for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if (a[1] > y !== b[1] > y) x.push(lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1]))); } return [Math.min(...x), Math.max(...x)]; };
  for (let k = 0; k < 8; k++) for (const dy of [0, 0.017]) {
    const y = 0.277 + k * 0.0515 + dy, [x0, x1] = span(OUT.kidney, y), R = [];
    for (let i = 0; i <= 5; i++) { const x = lerp(x0 + 0.019, x1 - 0.019, i / 5), z = hit.front(x, y)[2] - 0.012; R.push([[0, -0.0035], [0.003, -0.002], [0.003, 0.002], [0, 0.0045], [-0.034, 0.0055], [-0.034, -0.0045]].map(([d, h]) => [x, y + h, z + d])); } two('gloss', rows(R, { closed: true }));
  }
  // ---- бампер: боковые воздухозаборники, щели у колёс, жабры на крыльях ----
  lipOf(OUT.intake, [[-0.003, -0.004], [-0.001, 0.0015], [0.004, 0.001], [0.009, -0.006], [0.016, -0.05]], 'gloss'); floor(OUT.intake, 0.015, -0.046, 'mesh');
  lipOf(OUT.curtain, [[-0.003, -0.004], [-0.001, 0.0015], [0.003, 0.0005], [0.006, -0.008], [0.009, -0.05]], 'gloss'); floor(OUT.curtain, 0.008, -0.045, 'dark');
  for (const y of [0.27, 0.33, 0.39, 0.45]) two('gloss', bar([on(hit.front(0.825, y)), on(hit.front(0.862, y))], 0.008, 0.02, { r: 0.2, lift: -0.014 }));
  lipOf(OUT.vent, [[-0.004, -0.004], [-0.002, 0.003], [0.003, 0.0045], [0.007, 0.002], [0.009, -0.03]], 'gloss'); floor(OUT.vent, 0.008, -0.026, 'dark');
  for (const l of [[[0.965, 0.722], [0.868, 0.708]], [[1.004, 0.662], [0.908, 0.652]]]) two('gloss', bar(from('side', l), 0.011, 0.016, { r: 0.3, lift: -0.008 }));

  // ---- фары: ниша, два модуля с линзами, ходовые огни-«крючки» ----
  const L = edge(OUT.lamp), W = VIEW.lamp.w, deep = L.map(q => { const k = 0.075 * sstep(1.68, 1.95, q.p[2]) + 0.012; return add([q.p[0], lerp(q.p[1], 0.665, 0.12), q.p[2]], W, -k); });
  lipOf(OUT.lamp, [[-0.003, -0.004], [-0.0015, 0.0008], [0.0015, 0.0008], [0.003, -0.004]], 'dark'); two('bowl', rows([L.map(q => add(q.p, q.n, -0.003)), deep], { closed: true, face: 'in' })); two('bowl', patch(deep, VIEW.lamp));
  for (const l of [[[0.815, 0.722], [0.765, 0.662], [0.738, 0.628], [0.66, 0.6175], [0.636, 0.646]], [[0.652, 0.704], [0.604, 0.645], [0.578, 0.613], [0.498, 0.607], [0.468, 0.634]]]) two('drl', bar(sink(from('front', l.map(p => [...p, 0])), 0.016), 0.0088, 0.007, { r: 0.4, k: 8 }));
  for (const [x, y] of [[0.545, 0.659], [0.7, 0.677]]) {
    const n = unit([0.18, 0, 1]), o = add(hit.front(x, y), n, -0.042), u = unit(cross([0, 1, 0], n)), v = cross(n, u), ring = (r, d) => ringOf(o, u, v, r, n, d);
    const hex = (r, d) => Array.from({ length: 6 }, (_, i) => { const a = (i + 0.5) / 6 * TAU; return add(add(add(o, u, r * 1.12 * Math.cos(a) + 0.12 * r * Math.sin(a)), v, r * Math.sin(a)), n, d); }).flatMap((p, i, l) => { const q = l[(i + 1) % 6]; return [0, 0.25, 0.5, 0.75].map(t => p.map((c, k) => lerp(c, q[k], t))); });
    two('bezel', rows([hex(0.05, -0.02), hex(0.047, 0.012), hex(0.043, 0.012), ring(0.034, -0.004), ring(0.0325, -0.02)], { closed: true, face: n })); two('chrome', rows([ring(0.0345, -0.006), ring(0.0335, 0.0015), ring(0.0315, 0), ring(0.031, -0.008)], { closed: true, face: n })); two('beam', rows([0, 0.35, 0.7, 1, 1.25].map(a => ring(0.0325 * Math.sin(a) + 1e-4, 0.024 * (Math.cos(a) - 0.45))), { closed: true, face: n }));
  }
  // ---- фонари: тёмная ниша и светящаяся «Г» ----
  const T = edge(OUT.stop), tw = VIEW.stop.w, tdeep = T.map(q => add([q.p[0], lerp(q.p[1], 0.855, 0.08), q.p[2]], tw, -(0.03 * sstep(-1.84, -2.0, q.p[2]) + 0.008)));
  lipOf(OUT.stop, [[-0.003, -0.004], [-0.0015, 0.0008], [0.0015, 0.0008], [0.003, -0.004]], 'dark'); two('redbowl', rows([T.map(q => add(q.p, q.n, -0.003)), tdeep], { closed: true, face: 'in' })); two('redbowl', patch(tdeep, VIEW.stop));
  const tl = sink([[0.31, 0.862], [0.4, 0.856], [0.56, 0.852], [0.63, 0.842], [0.7, 0.808], [0.755, 0.798], [0.795, 0.806], [0.818, 0.84], [0.822, 0.893]].map(p => on(hit.rear(...p))), 0.013); two('tail', bar(smooth3(tl, 0.024), 0.021, 0.007, { r: 0.35, k: 8, taper: t => lerp(0.45, 1, sstep(0, 0.25, t)) }));
  two('tail', bar(sink(from('rear', [[0.4, 0.892], [0.5, 0.898], [0.6, 0.9], [0.68, 0.893]]), 0.012), 0.006, 0.005, { k: 6 })); two('rev', bar(sink(from('rear', [[0.45, 0.876], [0.62, 0.877]]), 0.016), 0.012, 0.005, { k: 6 }));
  const slot = from('rear', [[0.787, 0.41], [0.793, 0.5], [0.79, 0.59]]); two('dark', bar(slot, 0.036, 0.006, { r: 0.5 })); two('refl', bar(slot, 0.02, 0.011, { r: 0.4, taper: t => 0.35 + 0.65 * Math.max(0, Math.sin(t * PI)) ** 0.25 }));      // отражатели по углам бампера

  // ---- арки: отбортовка в цвет кузова, внутри чёрный подкрылок ----
  const kArch = x => clamp((x - 0.5) / 0.4, 0, 1);
  for (const f of FL) {
    const lo = Math.asin((0.175 - WY) / RA), K = 48, arc = (r, dx, fix) => Array.from({ length: K + 1 }, (_, i) => { const a = lerp(lo, PI - lo, i / K), z = f.c + RA * Math.cos(a), y = WY + RA * Math.sin(a), p = hit.side(z, y); return [fix ?? p[0] + dx, WY + r * Math.sin(a), f.c + r * Math.cos(a)]; }), up = [0, -1, 0];
    two('paint', rows([arc(RA, 0.0002), arc(RA - 0.0025, -0.002), arc(RA - 0.0035, -0.008), arc(RA - 0.002, -0.03)], { face: up }), { k: kArch }); two('dark', rows([arc(RA - 0.002, -0.028), arc(RA + 0.02, -0.05), arc(RA + 0.02, 0, 0.5)], { face: up }), { k: kArch }); two('dark', rows([arc(RA + 0.02, 0, 0.5), arc(0.05, 0, 0.5)], { face: [1, 0, 0] }));
    // торец расширителя: от крыла до его кромки. Нормаль у кромки завёрнута наружу, поэтому ребро блестит как скруглённое
    const pts = thin(f.L.filter(p => p[1] > 0.17).map(p => on(hit.side(...p))), 0.0006), n = pts.length, P = [], Q = [], U = [], I = [], ke = [], b = pts.map((q, i) => { const t = unit(sub(pts[Math.min(n - 1, i + 1)].p, pts[Math.max(0, i - 1)].p)), v = unit(cross(q.n, t)); return vec.dot(v, sub([q.p[0], WY, f.c], q.p)) > 0 ? v.map(x => -x) : v; });
    pts.forEach((q, i) => { for (const [d, w, e] of [[-0.002, 0.05, 0], [0, 0.9, 1]]) { P.push(...add(q.p, q.n, d)); Q.push(...unit(add(b[i], q.n, w))); U.push(i * 0.02, e * 0.01); ke.push(e * LIFT, e); } if (i < n - 1) I.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3); });
    const A = I.slice(0, 3).map(i => [P[i * 3] + ke[i * 2 + 1] * 0.02, P[i * 3 + 1], P[i * 3 + 2]]); if (vec.dot(cross(sub(A[1], A[0]), sub(A[2], A[0])), b[0]) < 0) for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]]; const low = q => q.p[2] < -1.4 ? OUT.under.d(...q.p, ...q.n) < 0 : q.p[2] > 1.4 && OUT.lip.d(...q.p, ...q.n) < 0; for (const [m, w] of [['paint', false], ['gloss', true]]) two(m, geo(P, Q, U, I.filter((_, i) => low(pts[i / 6 | 0]) === w)), { ke, kit: true });
    const seam = [[0.0045, 0.0005], [0.0015, 0.0011], [0, 0.0005]].map(([o, h]) => pts.map((q, i) => add(add(q.p, b[i], o), q.n, h))); two('dark', rows(seam, { ref: [0, pts.map(q => q.n)] }), { kit: true });      // резиновый кант между накладкой и крылом
  }

  // ---- низ: губа, пороги, диффузор ----
  const low = (pts, prof, taper) => { const l = pts.map((p, i) => { const n = S.normal(...p), h = unit([n[0], 0, n[2]]); return { p, n: h, k: taper(i / (pts.length - 1)) }; }); return prof.map(([o, y]) => l.map(q => [q.p[0] + q.n[0] * o * q.k, y, q.p[2] + q.n[2] * o * q.k])); };
  const nose = []; for (let i = 0; i <= 22; i++) nose.push(hit.front(0.86 * Math.sin(i / 22 * PI / 2), 0.225)); for (let z = nose[22][2] - 0.03; z > 1.8; z -= 0.03) nose.push(hit.side(z, 0.225));
  two('satin', rows(low(nose, [[-0.03, 0.19], [0.012, 0.182], [0.045, 0.176], [0.049, 0.171], [0.045, 0.164], [-0.12, 0.16]], t => 1 - 0.55 * sstep(0.75, 1, t)), { face: [0, 1, 0.3] }), { k: (x, y, z) => sstep(2.12, 1.88, z) });
  { const sill = []; for (let z = 1.0; z > -0.945; z -= 0.06) sill.push(hit.side(z, 0.215)); const prof = [[-0.012, 0.226, 0], [0.004, 0.218, 0], [0.02, 0.19, 0.85], [0.034, 0.184, 1], [0.036, 0.176, 1], [0.03, 0.168, 1], [-0.12, 0.162, 0]], R = low(sill, prof, t => 0.35 + 0.65 * sstep(0, 0.12, t) * sstep(1, 0.88, t));
    two('satin', rows(R, { face: [1, 0.4, 0] }), { ke: perRow(R, (j, p) => { const q = prof[j][2] * lerp(0.8, 1, sstep(0.5, 0.95, Math.abs(p[2] + 0.03))); return [q, q]; }) }); }
  // у расширенной машины на порогах и на губе стоят вертикальные плавники
  const X = z => hit.side(z, 0.215)[0], tip = [[0.86, 0.176], [0.875, 0.3], [0.85, 0.335], [0.82, 0.325], [0.7, 0.2], [0.68, 0.176]], fin = (l, x, k) => two('satin', plate(l, x, 0.007), { k, kit: true });
  fin(tip, X(0.78) + 0.028, 0.95); fin(tip.map(([z, y]) => [-0.03 - z, y]), X(-0.8) + 0.028, 0.95); fin([[1.835, 0.168], [1.86, 0.262], [1.885, 0.275], [1.99, 0.2], [2.0, 0.168]], 0.86 + 0.03, 0.9);
  // диффузор: наклонный лоток под трубами, под ним рёбра
  lipOf(OUT.pod, [[-0.003, -0.004], [0, 0.002], [0.005, 0.001], [0.009, -0.006], [0.014, -0.15]], 'gloss', false); one('dark', patch(ringAt(edge(OUT.pod), 0.013, -0.13), VIEW.rear));
  const tray = [[-1.9, 0.165], [-2.05, 0.178], [-2.2, 0.205], [-2.33, 0.243], [-2.388, 0.263]], side = d => tray.map(([z, y]) => [-0.505, -0.3, 0, 0.3, 0.505].map(x => [x, y + d, z])); one('satin', rows([...side(0), ...side(0.009).reverse(), side(0)[0]], {}));
  for (const [x, h] of [[0.068, 1], [0.2, 1], [0.33, 0.8], [0.455, 0.7]]) two('gloss', plate([[-2.392, 0.262], [-2.402, 0.262 - 0.062 * h], [-2.37, 0.262 - 0.082 * h], [-2.2, 0.205 - 0.045 * h], [-1.95, 0.163], [-2.05, 0.178], [-2.2, 0.205], [-2.33, 0.243]], x, 0.008));
  one('gloss', rows([-0.184, -0.17, -0.06, 0.06, 0.17, 0.184].map((x, i) => [[-2.3, 0.262], [-2.352, 0.268], [-2.362, 0.36], [-2.35, 0.448], [-2.3, 0.456]].map(([z, y]) => [x, y, z + (i % 5 ? 0 : 0.012)])), { face: [0, 0, -1] })); for (const x of [0.02, 0.06, 0.1, 0.14]) two('dark', plate([[-2.355, 0.29], [-2.369, 0.295], [-2.372, 0.425], [-2.355, 0.43]], x, 0.006));
  const pipe = [[0.0405, -0.03], [0.0415, 0.0], [0.044, 0.112], [0.0465, 0.116], [0.0495, 0.114], [0.0498, 0.108], [0.0485, 0.0], [0.048, -0.06]], pipeAt = x => (r, d) => Array.from({ length: 28 }, (_, i) => [x + r * Math.cos(i / 28 * TAU), 0.323 + r * Math.sin(i / 28 * TAU), -2.292 - d]); for (const x of [0.2705, 0.387]) { const q = pipeAt(x); two('steel', rows(pipe.map(p => q(...p)), { closed: true })); two('dark', cap(q(0.042, 0.02), [0, 0, -1])); }

  // ---- зеркала, ручки, плавник антенны, дворники, шильдик, номер ----
  const pin = 0.46, mir = (s, a) => { const g = Math.max(0, Math.sin(clamp(s, 0, 1) * PI)) ** 0.35, hy = lerp(0.055, 0.05, s) * (0.2 + 0.8 * g), hz = lerp(0.078, 0.068, s) * (0.2 + 0.8 * g), c = Math.cos(a), d = Math.sin(a), e = (Math.abs(c) ** 3 + Math.abs(d) ** 3) ** (-1 / 3), z = c * e * hz; return [lerp(0.836, 1.046, s) - 0.02 * d * (1 - s), 1.0 + lerp(0, 0.012, s) + d * e * hy, lerp(0.47, 0.405, s) + Math.max(z, -hz * 0.82) + (z > 0 ? 0.012 * g : 0)]; };
  two('carbon', rows(Array.from({ length: 13 }, (_, i) => Array.from({ length: 28 }, (_, j) => mir((1 - Math.cos(i / 12 * PI)) / 2, j / 28 * TAU))), { closed: true }), { pin }); two('mirror', cap(Array.from({ length: 24 }, (_, i) => { const a = i / 24 * TAU, q = (Math.abs(Math.cos(a)) ** 3.4 + Math.abs(Math.sin(a)) ** 3.4) ** (-1 / 3.4), x = 0.944 + 0.087 * q * Math.cos(a); return [x, 1.006 + 0.042 * q * Math.sin(a), lerp(0.47, 0.405, (x - 0.836) / 0.21) - 0.0625]; }), [0, 0, -1]), { pin });
  two('gloss', rows([[0.768, 0.945, 0.5, 0.03, 0.013], [0.8, 0.95, 0.487, 0.024, 0.0095], [0.85, 0.962, 0.468, 0.028, 0.011], [0.9, 0.975, 0.452, 0.034, 0.014]].map(([x, y, z, rz, ry]) => Array.from({ length: 14 }, (_, j) => { const a = j / 14 * TAU; return [x, y + ry * Math.sin(a), z + rz * Math.cos(a)]; })), { closed: true }), { pin });
  const hx = [hit.side(-0.237, 0.829)[0], hit.side(-0.493, 0.829)[0]]; two('paint', rows(Array.from({ length: 13 }, (_, i) => { const t = i / 12 * 2 - 1, e = Math.sqrt(Math.max(0, 1 - t ** 8)), x0 = lerp(...hx, (1 - t) / 2); return Array.from({ length: 12 }, (_, j) => { const a = j / 12 * TAU; return [x0 - 0.0035 + 0.0065 * Math.cos(a) * (0.4 + 0.6 * e) - 0.004 * t ** 8, 0.8305 + 0.0125 * Math.sin(a) * (0.35 + 0.65 * e), -0.365 + 0.108 * t]; }); }), { closed: true }));
  one('gloss', rows(Array.from({ length: 12 }, (_, i) => { const t = i / 11, z = lerp(-0.955, -1.135, t), y = hit.top(0, z)[1] - 0.004, h = 0.05 * Math.sin(t * PI * 0.62) ** 1.4 * (1 - sstep(0.93, 1, t)), w = 0.017 * Math.sin((0.06 + 0.9 * t) * PI) ** 0.6; return [[w, 0], [w * 0.7, 0.35], [w * 0.28, 0.85], [0, 1], [-w * 0.28, 0.85], [-w * 0.7, 0.35], [-w, 0]].map(([x, k]) => [x, y + h * k, z]); }), { face: [0, 1, 0] }));
  for (const l of [[[0.6, 0.775], [0.42, 0.772], [0.2, 0.752], [0.02, 0.72]], [[-0.02, 0.8], [-0.2, 0.79], [-0.42, 0.75], [-0.56, 0.7]]]) { const q = from('top', l, 0.08); one('dark', bar(q, 0.011, 0.013, { lift: 0.012, k: 6 })); one('dark', bar(q, 0.005, 0.012, { lift: 0.004, k: 6 })); }
  for (const [view, x, y, r] of [['front', 0, 0.726, 0.031], ['rear', 0, 0.905, 0.031]]) { const { p, n } = on(hit[view](x, y)), u = [1, 0, 0], v = unit(cross(n, u)), R = (q, d) => ringOf(p, u, v, q, n, d, 28); one('chrome', rows([R(r, -0.004), R(r, 0.004), R(r * 0.93, 0.006), R(r * 0.88, 0.0045)], { closed: true, face: n })); one('badge', cap(R(r * 0.885, 0.0046), n)); }
  {                                                          // номер стоит в чёрной рамке на крышке багажника
    const N = 10, at = (u, v, d) => add(hit.rear(lerp(0.26, -0.26, u), lerp(0.662, 0.774, v)), [0, 0, -1], d), P = [], U = [], I = []; for (let j = 0; j < 2; j++) for (let i = 0; i <= N; i++) { P.push(...at(i / N, j, 0.012)); U.push(i / N, j); } for (let i = 0; i < N; i++) I.push(i, i + 1, i + N + 1, i + 1, i + N + 2, i + N + 1);
    const f = [[-0.02, -0.06], [1.02, -0.06], [1.02, 1.06], [-0.02, 1.06]], R = [0.0105, -0.01].map(d => f.flatMap((p, i) => { const q = f[(i + 1) % 4]; return Array.from({ length: 6 }, (_, k) => at(lerp(p[0], q[0], k / 6), lerp(p[1], q[1], k / 6), d)); })); one('plate', geo(P, null, U, I)); one('dark', rows(R, { closed: true })); one('dark', patch(R[0], VIEW.rear));
  }
  { const o = smooth([[0.775, -1.4], [0.865, -1.4], [0.885, -1.42], [0.885, -1.58], [0.865, -1.6], [0.775, -1.6], [0.755, -1.58], [0.755, -1.42]], true, 0.02).map(p => on(hit.top(...p))); one('dark', mirrored(sweep(o, [[-0.0016, 0.0002], [0, 0.0007], [0.0016, 0.0002]], { closed: true }))); }      // лючок бензобака — только справа
  return out;
}
