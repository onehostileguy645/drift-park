// car.js — машина игрока и соперников (кузов, салон, колёса, свет) и машины, припаркованные у обочин
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU, V3, rng, lerp, clamp, sstep } from './util.js';
import { scene, assemble, instances, indexed, put, box, cyl, lathe, rod, geoOf, twinOf, ease } from './core.js';
import { pbr, M, U, paintOf, plasticOf } from './materials.js';
import { TEX, canvas, canvasTex, relief } from './textures.js';
import { PARKED_SHAPES, loft, ring, stations, decalGeometry, bodyMaps } from './carbody.js';
import { geometry, geo, rows, vec } from './bodykit.js';
import { R, buildMesh, buildRough, hit, flare, slab, stretch, stretchD } from './coupe.js';
import { coupeParts } from './coupeparts.js';
import { coupeSkin, chart, chartUV, CLEAN } from './coupeskin.js';
import { PARKED, groundY } from './plan.js';
import { head, tail } from './light.js';
import { WHEEL_R, RIM_COLORS } from './tuning.js';
import { wrapped, setShell, makeSheet, drawSkin, NONE } from './wrap.js';

const WHEELS = [[0.815, 1.42], [-0.815, 1.42], [0.84, -1.36], [-0.84, -1.36]];
export const PAINTS = [['Синяя', 0x16489a], ['Красная', 0xa30d10], ['Чёрная', 0x08090b], ['Белая', 0xd9d8d2], ['Оранжевая', 0xd04a06], ['Зелёная', 0x0c4a30], ['Серая', 0x50565d]];
const lean = ({ metalnessMap, ...o }) => o, PI = Math.PI;
const SHINE = [[1, 1, 1], [1.05, 2.1, 1], [1.8, 0.35, 0.001], [0.12, 2.6, 1], [0.75, 1.8, 1]];      // отделка краски: во сколько раз меняются шероховатость и металл, сколько лака
const tone = new THREE.Color(), film = () => ({ tSkin: { value: NONE }, uShade: { value: new THREE.Vector4() }, uTint: { value: new THREE.Color() }, uRoof: { value: 0 } });

// ---------------- рисунки ----------------
const draw = (w, h, fn) => { const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.lineCap = g.lineJoin = 'round'; fn(g, w, h); return c; };
const poly = (g, p) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
const clampTex = t => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
const FONT = 'Bahnschrift,"DIN Alternate","Arial Narrow",Arial,sans-serif';
const decal = (c, o = {}, e) => { const m = pbr({ map: clampTex(canvasTex(c, true)), normalMap: clampTex(relief(c, 1.6)), transparent: true, depthWrite: false, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, ...(e && { emissiveMap: clampTex(canvasTex(e, true)), emissive: 0xffffff }), ...o }, 'CAR'); m.userData.layer = 1; return m; };

function carbonSet() {                                       // саржевое плетение: нити идут ступеньками 2×2
  const n = 64, c = draw(n, n, g => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const up = (x + y) % 4 < 2, q = up ? g.createLinearGradient(x * 8, 0, x * 8 + 8, 0) : g.createLinearGradient(0, y * 8, 0, y * 8 + 8), v = up ? 58 : 34; q.addColorStop(0, `rgb(${v * 0.5},${v * 0.5},${v * 0.52})`); q.addColorStop(0.5, `rgb(${v},${v},${v * 1.04})`); q.addColorStop(1, `rgb(${v * 0.5},${v * 0.5},${v * 0.52})`); g.fillStyle = q; g.fillRect(x * 8, y * 8, 8, 8); } });
  const map = canvasTex(c, true), normalMap = relief(c, 3); for (const t of [map, normalMap]) t.repeat.setScalar(1 / 0.032); return { map, normalMap };
}
const plateArt = () => draw(832, 180, g => { g.fillStyle = '#dcdcd6'; g.beginPath(); g.roundRect(4, 4, 824, 172, 22); g.fill(); g.lineWidth = 7; g.strokeStyle = '#111'; g.beginPath(); g.roundRect(14, 14, 804, 152, 16); g.stroke(); g.beginPath(); g.moveTo(628, 16); g.lineTo(628, 164); g.stroke(); g.fillStyle = '#111'; g.font = `700 138px ${FONT}`; g.textAlign = 'center'; g.fillText('Д360ФТ', 322, 138); g.font = `700 92px ${FONT}`; g.fillText('77', 724, 110); });
const scriptArt = () => draw(512, 72, g => { g.fillStyle = '#d5d8dc'; g.font = `600 62px ${FONT}`; g.textAlign = 'center'; g.letterSpacing = '6px'; g.fillText('DRIFT PARK', 259, 57); });
const meshArt = () => draw(64, 112, g => { g.fillStyle = '#030304'; g.fillRect(0, 0, 64, 112); g.strokeStyle = '#33363b'; g.lineWidth = 8; for (const [x, y] of [[32, 19], [0, 75], [64, 75], [32, 131]]) { g.beginPath(); for (let k = 0; k < 6; k++) { const a = (k + 0.5) * TAU / 6; g[k ? 'lineTo' : 'moveTo'](x + 37 * Math.cos(a), y + 37 * Math.sin(a)); } g.closePath(); g.stroke(); } });      // соты решётки
const discArt = () => draw(512, 512, g => {                  // тормозной диск: проточки, сверлёные отверстия, тёмная ступица
  const q = g.createRadialGradient(256, 256, 0, 256, 256, 256); for (const [t, v] of [[0, 58], [0.5, 50], [0.53, 34], [0.56, 128], [0.97, 142], [1, 90]]) q.addColorStop(t, `rgb(${v},${v},${v + 3})`); g.fillStyle = q; g.fillRect(0, 0, 512, 512); g.lineWidth = 1; for (let r = 146; r < 250; r += 2.6) { g.strokeStyle = r % 5 < 2.6 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.12)'; g.beginPath(); g.arc(256, 256, r, 0, 7); g.stroke(); }
  g.fillStyle = '#08080a'; for (let k = 0; k < 40; k++) for (let j = 0; j < 3; j++) { const a = (k + j * 0.36) * TAU / 40, r = 166 + j * 32; g.beginPath(); g.arc(256 + r * Math.cos(a), 256 + r * Math.sin(a), 5, 0, 7); g.fill(); }
});
function tyreSet() {                                         // u — по кругу, v — поперёк: боковина с надписью, плечо, протектор
  const c = draw(2048, 512, (g, W, H) => {
    g.fillStyle = '#707070'; g.fillRect(0, 0, W, H); const r = rng(9);
    for (const s of [0, 1]) { g.save(); if (s) { g.translate(0, H); g.scale(1, -1); } g.fillStyle = '#8a8a8a'; g.font = `700 44px ${FONT}`; for (let k = 0; k < 4; k++) g.fillText(k & 1 ? 'STREET R20' : 'DRIFT PARK', 60 + k * 512, 84); g.strokeStyle = '#8e8e8e'; g.lineWidth = 3; for (const y of [18, 26, 112, 120]) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); } g.lineWidth = 4; g.strokeStyle = '#4a4a4a'; for (let x = 0; x < W; x += 16) { g.beginPath(); g.moveTo(x, 128); g.lineTo(x + 7, 158); g.stroke(); } g.restore(); }
    g.fillStyle = '#1b1b1b'; for (const y of [196, 240, 272, 316]) g.fillRect(0, y - 6, W, 12); g.strokeStyle = '#242424'; g.lineWidth = 5; for (let x = 0; x < W; x += 32) for (const [a, b, d] of [[160, 190, 14], [202, 234, 10], [278, 310, -10], [322, 352, -14]]) { g.beginPath(); g.moveTo(x + r() * 3, a); g.lineTo(x + d, b); g.stroke(); }
  });
  return { normalMap: relief(c, 5), color: 0x141415, roughness: 0.86 };
}

// ---------------- колёса ----------------
// Спица: l — точки [радиус, угол, вынос наружу], w и d — ширина и толщина в начале и в конце. Грани с фаской лежат отдельными полосами, поэтому рёбра острые
function spoke(l, w, d, n = 9) {
  const at = i => { const t = i / n * (l.length - 1), k = Math.min(l.length - 2, t | 0), f = t - k, q = (j, c) => l[clamp(j, 0, l.length - 1)][c]; return [0, 1, 2].map(c => { const [a, b, e, g] = [q(k - 1, c), q(k, c), q(k + 1, c), q(k + 2, c)]; return 0.5 * (2 * b + (e - a) * f + (2 * a - 5 * b + 4 * e - g) * f * f + (3 * b - a - 3 * e + g) * f ** 3); }); }, xyz = ([r, a, x]) => [x, r * Math.cos(a), r * Math.sin(a)], prof = [[-0.5, -1], [-0.5, -0.3], [-0.3, 0], [0.3, 0], [0.5, -0.3], [0.5, -1]];
  const R = Array.from({ length: n + 1 }, (_, i) => { const p = xyz(at(i)), a = xyz(at(Math.max(0, i - 0.01))), b = xyz(at(Math.min(n, i + 0.01))), t = vec.unit(vec.sub(b, a)), s = vec.unit(vec.cross(t, [1, 0, 0])), u = vec.cross(s, t), f = i / n; return prof.map(([x, y]) => vec.add(vec.add(p, s, x * lerp(...w, f)), u, y * lerp(...d, f))); });
  return mergeGeometries(prof.slice(1).map((_, j) => rows(R.map(r => [r[j], r[j + 1]]), { face: j === 2 ? [1, 0, 0] : j < 2 ? vec.sub(R[n >> 1][0], R[n >> 1][5]) : vec.sub(R[n >> 1][5], R[n >> 1][0]) })));
}
function wheelSet() {
  const prof = [[0.262, -0.118], [0.275, -0.13], [0.3, -0.138], [0.325, -0.134], [0.338, -0.121], [0.3445, -0.1], [0.345, -0.05], [0.345, 0.05], [0.3445, 0.1], [0.338, 0.121], [0.325, 0.134], [0.3, 0.138], [0.275, 0.13], [0.262, 0.118]], tyre = lathe(prof, 56).rotateZ(PI / 2);
  const barrel = l => lathe([[0.24, -0.115], [0.262, -0.122], [0.27, -0.118], [0.262, -0.1], [0.236, -0.08], [0.226, 0.0], ...l], 56).rotateZ(-PI / 2), flat = [[0.236, 0.07], [0.25, 0.098], [0.262, 0.112], [0.272, 0.12], [0.266, 0.127], [0.258, 0.121], [0.25, 0.1]], deep = [[0.23, 0.035], [0.238, 0.1], [0.256, 0.114], [0.273, 0.121], [0.266, 0.129], [0.254, 0.118], [0.246, 0.102]];
  const hub = x => [lathe([[0, x + 0.012], [0.026, x + 0.012], [0.031, x + 0.008], [0.033, x - 0.004], [0.052, x - 0.008], [0.06, x - 0.016], [0.062, x - 0.05]].reverse(), 30).rotateZ(-PI / 2), ...Array.from({ length: 5 }, (_, k) => cyl(0.0075, 0.0085, 0.012, 6).rotateZ(PI / 2).translate(x - 0.004, 0.044, 0).rotateX((k + 0.5) * TAU / 5))];
  const twin = [barrel(flat), ...hub(0.074)], mesh = [barrel(flat), ...hub(0.066)], dish = [barrel(deep), ...hub(0.05)];
  for (let k = 0; k < 5; k++) for (const s of [1, -1]) { const a = k * TAU / 5; twin.push(spoke([[0.036, a + s * 0.36, 0.068], [0.1, a + s * 0.165, 0.07], [0.18, a + s * 0.175, 0.083], [0.256, a + s * 0.205, 0.107]], [0.03, 0.0225], [0.034, 0.03])); }      // пять пар спиц: у ступицы сходятся, к ободу расходятся
  for (let k = 0; k < 10; k++) for (const s of [1, -1]) { const a = k * TAU / 10; mesh.push(spoke([[0.04, a, 0.06], [0.12, a + s * 0.05, 0.062], [0.19, a + s * 0.17, 0.076], [0.256, a + s * TAU / 20, 0.105]], [0.0165, 0.012], [0.028, 0.02])); }      // частая сетка
  for (let k = 0; k < 6; k++) { const a = k * TAU / 6; dish.push(spoke([[0.04, a, 0.044], [0.12, a, 0.044], [0.234, a, 0.036]], [0.05, 0.082], [0.026, 0.024], 5)); } for (let k = 0; k < 30; k++) { const a = k * TAU / 30; dish.push(cyl(0.0042, 0.0042, 0.012, 6).rotateZ(PI / 2).translate(0.112, 0.249 * Math.cos(a), 0.249 * Math.sin(a))); }      // глубокая полка с заклёпками
  const cap = (y, s) => new THREE.CircleGeometry(0.19, 48).rotateY(s * PI / 2).translate(y, 0, 0), disc = mergeGeometries([cap(0.004, 1), cap(-0.028, -1), new THREE.CylinderGeometry(0.19, 0.19, 0.032, 48, 1, true).rotateZ(PI / 2).translate(-0.012, 0, 0)].map(indexed)); { const uv = disc.attributes.uv, p = disc.attributes.position; for (let i = 0; i < uv.count; i++) if (Math.hypot(p.getY(i), p.getZ(i)) > 0.189) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * 0.985, 0.5 + (uv.getY(i) - 0.5) * 0.985); }
  return { tyre, rims: [twin, mesh, dish].map(l => mergeGeometries(l.map(g => { const q = indexed(g); q.clearGroups(); return q; }))), disc, cal: mergeGeometries([box(0.082, 0.1, 0.23, 0.03), box(0.02, 0.05, 0.13, 0.008).translate(0.04, 0, 0)].map(indexed)) };
}

// ---------------- машина игрока и соперников ----------------
// buildCar() готовит детали один раз и собирает из них машину игрока. addCar() собирает ещё одну: геометрию и материалы она берёт те же,
// а своё у неё лишь то, чем машины отличаются: точки кузова под чужой тюнинг, краска, лампы, диски и шины
let make = null; export const addCar = () => make(false);
export function buildCar() {
  const heap = new Map();
  const weave = carbonSet(), trim = pbr({ ...lean(TEX.plastic), color: 0x17181a }, 'CAR'), carbon = pbr({ ...weave, color: 0xffffff, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.05 }, 'CAR'), satin = pbr({ ...weave, color: 0xb4b4b4, roughness: 0.6, specularIntensity: 0.35, clearcoat: 0.15, clearcoatRoughness: 0.3 }, 'CAR'), gloss = pbr({ color: 0x08090a, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 }, 'CAR');
  const pane = (color, opacity) => { const m = pbr({ color, roughness: 0.03, transparent: true, opacity, premultipliedAlpha: true, depthWrite: false }, 'CAR', 'GLASS', 'NOAO'); m.userData.layer = 1; return m; }, lamp = (color, emissive) => pbr({ color, roughness: 0.25, emissive, emissiveIntensity: 0 }, 'CAR'), metal = (color, roughness) => pbr({ color, metalness: 1, roughness }, 'CAR');
  const comb = canvasTex(meshArt(), true), combN = relief(meshArt(), 3); for (const t of [comb, combN]) t.repeat.set(1 / 0.02, 1 / 0.035);
  const M1 = {                                               // материалы кузова и навесных деталей по именам из coupeparts.js
    paint: pbr({ ...coupeSkin(), clearcoat: 1, clearcoatRoughness: 0.035, color: 0xffffff }, 'CAR', 'SKIN'), glass: pane(0x07090b, 0.55), black: gloss, gloss, under: gloss, roof: pbr({ ...weave, color: 0xffffff, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.05 }, 'CAR', 'SKIN'), carbon, satin, dark: trim, mesh: pbr({ map: comb, normalMap: combN, color: 0xffffff, roughness: 0.5 }, 'CAR'),
    lamp: pane(0x0c1014, 0.1), bowl: pbr({ color: 0x0b0d10, roughness: 0.5, metalness: 0.2 }, 'CAR'), bezel: metal(0x2a2d32, 0.28), chrome: metal(0xd9dde2, 0.12), beam: pbr({ color: 0x141b23, roughness: 0.06, emissive: 0xf4f8ff, emissiveIntensity: 0, clearcoat: 1, clearcoatRoughness: 0.02 }, 'CAR'), drl: lamp(0xe8ecf2, 0xffffff),
    stop: pane(0x3a0205, 0.55), redbowl: pbr({ color: 0x1a0204, roughness: 0.85 }, 'CAR'), tail: lamp(0x9c120c, 0xff2412), rev: lamp(0xa9a9a9, 0xfff4e4), stopbar: lamp(0x4a0808, 0xff1a0c), refl: pbr({ color: 0x7c0a0a, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }, 'CAR'),
    steel: pbr({ ...TEX.steel, side: THREE.DoubleSide, color: 0xc4c6ca }, 'CAR'), mirror: metal(0xcfd6dc, 0.03), badge: gloss, plate: pbr({ map: canvasTex(plateArt(), true), emissiveMap: canvasTex(plateArt(), true), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.42 }, 'CAR'), script: decal(scriptArt()),
  };
  const add = (m, q) => { const mat = typeof m === 'string' ? M1[m] : m, id = q.kit ? 'kit' : 'all'; if (mat === M1.paint || mat === M1.roof) q = wrapped(q); if (mat === trim) { const u = q.g.attributes.uv.array; for (let i = 0; i < u.length; i++) u[i] *= 4; } if (!heap.has(mat)) heap.set(mat, {}); (heap.get(mat)[id] ||= []).push(q); };      // копим детали, в конце каждая куча — один меш

  // кузов: краска, стёкла, чёрные вставки. Расширители арок (flare) — отдельные куски той же поверхности
  const cm = buildMesh(), metres = { chart, uv: (c, x, y, z) => c === 1 ? [z, x] : c ? [x, y] : [z, y] };
  for (const k in R) if (k !== 'gone') { const wing = k.startsWith('flare'), pt = k === 'paint' || k === 'flare'; add(k === 'flare' ? 'paint' : k === 'flareU' ? 'under' : k, { g: geometry(cm, r => r === R[k], pt ? { chart, uv: chartUV } : metres), wing }); }
  for (const { m, g, ...o } of coupeParts()) { if (m === 'paint') { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, ...CLEAN); } add(m, { g, ...o }); }
  { const at = (u, v) => vec.add(hit.rear(lerp(-0.3, -0.53, u), lerp(0.692, 0.726, v)), [0, 0, -1], 0.0012), P = [], U = [], I = []; for (let j = 0; j < 2; j++) for (let i = 0; i < 7; i++) { P.push(...at(i / 6, j)); U.push(i / 6, j); } for (let i = 0; i < 6; i++) I.push(i, i + 1, i + 7, i + 1, i + 8, i + 7); add('script', { g: geo(P, null, U, I) }); }
  // грубая копия кузова: снаружи по ней рисуется тень, а вывернутая наизнанку она видна через стёкла как обшивка салона
  const rough = buildRough();
  add(trim, { g: geometry(rough, r => r === 0, { flip: true, put: (p, n) => { for (let k = 0; k < 3; k++) p[k] -= n[k] * 0.024; } }) });

  // салон, каркас безопасности, водитель. pin — место, вместе с которым едут детали, когда машину удлиняют: сиденья не растягиваются
  const dark = plasticOf(0x141416), cloth = plasticOf(0x26282c), red = plasticOf(0x8d1616), cage = paintOf(0xb9bcc0), skinC = plasticOf(0xc9c9c6), screen = pbr({ color: 0x0b0d11, roughness: 0.12 }, 'CAR'), inside = (pin, fn) => { for (const [g, m] of assemble(fn)) add(m, { g, pin }); };
  inside(undefined, () => {
    put(dark, box(1.66, 0.1, 1.86), 0, 0.225, 0.04); put(dark, box(0.8, 0.36, 4.2), 0, 0.36, -0.05); put(dark, box(1.42, 0.05, 1.9), 0, 0.3, -0.15); put(dark, box(0.26, 0.3, 1.2, 0.04), 0, 0.48, 0.05); for (const s of [1, -1]) put(cloth, box(0.06, 0.46, 1.36, 0.02), s * 0.74, 0.67, -0.1);
    for (const s of [1, -1]) { rod(cage, [s * 0.62, 0.4, -0.78], [s * 0.54, 1.25, -0.76], 0.022, 0.022, 8); rod(cage, [s * 0.54, 1.25, -0.76], [s * 0.52, 0.97, -1.42], 0.02, 0.02, 8); } rod(cage, [-0.54, 1.25, -0.76], [0.54, 1.25, -0.76], 0.022, 0.022, 8); rod(cage, [-0.6, 0.55, -0.78], [0.54, 1.23, -0.77], 0.018, 0.018, 8); rod(cage, [0.6, 0.55, -0.78], [-0.54, 1.23, -0.77], 0.018, 0.018, 8);
  });
  inside(0.6, () => { put(dark, box(1.34, 0.22, 0.34, 0.06), 0, 0.85, 0.52); put(dark, box(1.1, 0.04, 0.2, 0.015), 0, 0.9, 0.72); put(dark, box(0.36, 0.1, 0.12, 0.03), 0.37, 0.985, 0.47); put(screen, box(0.3, 0.13, 0.014), -0.02, 0.975, 0.36, -0.2); });
  inside(-1.3, () => put(dark, box(1.3, 0.05, 0.62), 0, 0.94, -1.3));
  inside(-0.3, () => {
    for (const s of [1, -1]) { put(cloth, box(0.5, 0.18, 0.52, 0.05), s * 0.37, 0.47, -0.16, -0.12); put(cloth, box(0.5, 0.66, 0.13, 0.05), s * 0.37, 0.82, -0.5, -0.2); put(red, box(0.16, 0.6, 0.14, 0.04), s * 0.37, 0.82, -0.497, -0.2); put(cloth, box(0.27, 0.19, 0.1, 0.04), s * 0.37, 1.19, -0.6, -0.12); }
    put(dark, new THREE.TorusGeometry(0.165, 0.016, 8, 28), 0.37, 0.9, 0.31, -0.42); put(dark, box(0.3, 0.05, 0.03), 0.37, 0.9, 0.31, -0.42);
    put(red, new THREE.CapsuleGeometry(0.165, 0.3, 4, 12), 0.37, 0.8, -0.32, -0.16); put(skinC, new THREE.SphereGeometry(0.135, 20, 14).scale(0.92, 1.05, 1.12), 0.37, 1.16, -0.36); put(screen, new THREE.SphereGeometry(0.13, 20, 8, PI * 0.12, PI * 0.76, 1.12, 0.62).scale(0.95, 1.05, 1.13), 0.37, 1.16, -0.354);
    for (const s of [1, -1]) { rod(red, [0.37 + s * 0.17, 0.98, -0.3], [0.37 + s * 0.2, 0.86, -0.02], 0.056, 0.046, 10); rod(red, [0.37 + s * 0.2, 0.86, -0.02], [0.37 + s * 0.16, 0.94, 0.26], 0.046, 0.034, 10); put(dark, new THREE.SphereGeometry(0.046, 12, 8), 0.37 + s * 0.158, 0.94, 0.29); put(dark, box(0.045, 0.36, 0.02, 0.006), 0.37 + s * 0.075, 0.9, -0.155, -0.12, 0, s * 0.08); }      // руки в перчатках и ремни
  });

  // спойлеры: кромка на багажнике, GT на «лебединых шеях», двойное крыло
  const deck = (x, z) => hit.top(x, z)[1], lp = [], lu = [], N = 32, lip = i => { const x = lerp(-0.6, 0.6, i / N), e = 1 - Math.abs(x / 0.6) ** 6, b = hit.rear(x, 0.99)[2] - 0.028, y0 = deck(x, b + 0.16), y1 = deck(x, b + 0.07); return [[x, y0 + 0.001, b + 0.16], [x, y1 + 0.004 + 0.012 * e, b + 0.075], [x, y1 + 0.008 + 0.038 * e, b], [x, y1 + 0.002 + 0.03 * e, b - 0.003], [x, y1 - 0.012, b + 0.034]]; };
  for (let i = 0; i < N; i++) { const a = lip(i), b = lip(i + 1); for (let k = 0; k < 4; k++) for (const p of [a[k], a[k + 1], b[k], b[k], a[k + 1], b[k + 1]]) { lp.push(...p); lu.push(p[0], p[2] + p[1]); } } const lipG = geoOf(lp, null, lu), wingM = Object.assign(carbon.clone(), { onBeforeCompile: carbon.onBeforeCompile, side: THREE.DoubleSide });
  // Крылья: перевёрнутый самолётный профиль. w — размах, c — хорда, th — толщина, bow — прогиб середины вниз, tilt — угол атаки
  const foil = (w, c, th, bow, tilt, y0, z0) => {
    const p = [], u = [], I = [], nx = 22, m = 20, ct = Math.cos(tilt), st = Math.sin(tilt); for (let i = 0; i <= nx; i++) { const x = lerp(-w / 2, w / 2, i / nx), dy = -bow * (1 - (2 * x / w) ** 2); for (let k = 0; k <= m; k++) { const a = k / m * TAU, s = (1 - Math.cos(a)) / 2, y = (Math.sin(a) > 0 ? 0.35 : -1) * th * (2.96 * Math.sqrt(s) - 1.26 * s - 3.52 * s * s + 2.84 * s ** 3 - 1.02 * s ** 4) - 0.02 * Math.sin(s * PI), l = s * c; p.push(x, y0 + dy + y * ct + l * st, z0 - l * ct + y * st); u.push(x, l); } }
    for (let i = 0; i < nx; i++) for (let k = 0; k < m; k++) { const a = i * (m + 1) + k, b = a + m + 1; I.push(a, b, a + 1, a + 1, b, b + 1); } return geoOf(p, null, u, I);
  };
  const plateG = (l, x, d) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(l.map(([z, y]) => new THREE.Vector2(z, y))), { depth: d, bevelEnabled: false }).rotateY(-PI / 2).translate(x + d / 2, 0, 0); return g; };      // пластина по контуру (z, y) толщиной d
  const wingOf = l => mergeGeometries(l.map(g => { const q = indexed(g.clone()); q.clearGroups(); return q; })), d1 = deck(0.42, -2.0), d2 = deck(0.5, -1.93);
  const wingG = [null, lipG,
    wingOf([foil(1.56, 0.28, 0.02, 0.012, 0.16, 1.292, -2.03), ...[-1, 1].flatMap(s => [plateG([[-1.99, 1.225], [-1.99, 1.33], [-2.04, 1.375], [-2.35, 1.375], [-2.35, 1.24], [-2.25, 1.21]], s * 0.782, 0.01), plateG([[-1.9, d1 + 0.03], [-1.92, d1 - 0.02], [-2.08, d1 - 0.03], [-2.02, 1.12], [-1.985, 1.27], [-1.995, 1.325], [-2.03, 1.345], [-2.1, 1.32], [-2.14, 1.292], [-2.15, 1.335], [-2.04, 1.385], [-1.96, 1.365], [-1.93, 1.28], [-1.94, 1.14]], s * 0.42, 0.012)])]),
    wingOf([foil(1.8, 0.34, 0.024, 0.02, 0.13, 1.42, -2.02), foil(1.8, 0.15, 0.012, 0.02, 0.5, 1.488, -2.34), ...[-1, 1].flatMap(s => [plateG([[-1.95, 1.34], [-1.95, 1.46], [-2.03, 1.54], [-2.5, 1.62], [-2.5, 1.4], [-2.35, 1.31]], s * 0.902, 0.012),
      plateG([[-1.85, d2 - 0.02], [-2.03, d2 - 0.03], [-1.98, 1.32], [-1.99, 1.49], [-2.05, 1.52], [-2.18, 1.495], [-2.2, 1.45], [-2.21, 1.53], [-2.05, 1.57], [-1.94, 1.53], [-1.91, 1.32]], s * 0.5, 0.014)])])];

  // Слить кучу в один меш и запомнить для каждой точки, как она едет за настройками: K, E — доли ширины и подъёма кромки расширителя,
  // S — доля прибавки длины, D — насколько здесь растягивается сам материал (от этого зависят нормали), G — наклон расширителя
  const pieces = [], solid = (l, m, role = '', id = 0) => {
    const g = l.length > 1 || l[0].g.groups.length ? mergeGeometries(l.map(({ g }) => { const q = indexed(g); q.clearGroups(); q.morphAttributes = {}; return q; })) : indexed(l[0].g), P = g.attributes.position.array.slice(), Q = g.attributes.normal.array.slice(), n = P.length / 3, K = new Float32Array(n), E = new Float32Array(n), S = new Float32Array(n), D = new Float32Array(n), G = l.some(q => q.wing) ? new Float32Array(n * 2) : null; let i = 0;
    for (const { g: { attributes: { position: { count } } }, k = 0, ke, pin, wing } of l) for (let j = 0; j < count; j++, i++) {
      const x = Math.abs(P[i * 3]), y = P[i * 3 + 1], z = P[i * 3 + 2]; S[i] = stretch(pin ?? z); D[i] = pin === undefined ? stretchD(z) : 0; if (ke) { K[i] = ke[j * 2]; E[i] = ke[j * 2 + 1]; continue; } if (!wing) { K[i] = E[i] = typeof k === 'function' ? k(x, y, z) : k; continue; }
      K[i] = slab(z, y); E[i] = 1; const h = 0.003; G[i * 2] = (slab(z, y + h) - slab(z, y - h)) / (2 * h); G[i * 2 + 1] = (slab(z + h, y) - slab(z - h, y)) / (2 * h);
    }
    g.computeBoundingSphere(); g.boundingSphere.radius += 0.3; const o = { g, m, role, id, k: { P, Q, K, E, S, D, G } }; pieces.push(o); return o;
  };
  for (const [m, { all, kit: wide }] of heap) { if (all) solid(all, m); if (wide) solid(wide, m, 'kit'); } wingG.forEach((g, i) => g && solid([{ g, pin: -2.1 }], wingM, 'wing', i));
  setShell(pieces.filter(q => q.m === M1.paint || q.m === M1.roof).map(({ g, k }) => ({ P: k.P, Q: k.Q, uv: g.attributes.aS.array, index: g.index.array })));
  // тень отбрасывает грубая копия кузова чуть меньше настоящего: 3 тысячи треугольников вместо 100 и без самозатенения
  const hull = geometry(rough, () => true), feet = hull.attributes.position.count, wheelP = WHEELS.map(([x, z]) => cyl(0.33, 0.33, 0.2, 14).rotateZ(PI / 2).translate(x, WHEEL_R, z)); hull.scale(0.975, 0.985, 0.985);
  solid([{ g: hull, k: (x, y, z) => flare(z, y) }, ...wheelP.map(g => ({ g, k: 1 }))], new THREE.MeshBasicMaterial(), 'shadow').k.feet = feet; const wingShadow = new THREE.BoxGeometry(1, 0.02, 1);

  // ---- колёса: покрышка, кованый диск, сверлёный тормозной диск, суппорт ----
  const { tyre, rims, disc, cal } = wheelSet(), rimP = rims.map(g => g.attributes.position.array.slice()), tyreM = pbr(tyreSet()), rimM = pbr({ ...TEX.steel, color: 0xf2f4f8, roughness: 0.8, metalness: 0.62 }, 'CAR'), discM = pbr({ map: canvasTex(discArt(), true), color: 0xffffff, roughness: 0.42, metalness: 0.8 }), calM = pbr({ ...lean(TEX.plastic), color: 0xb81a12 });
  const bc = draw(256, 256, g => { const q = g.createRadialGradient(128, 128, 0, 128, 128, 120); for (const [t, v, a] of [[0, 120, 0.9], [0.16, 150, 0.9], [0.3, 70, 0.55], [0.8, 95, 0.5], [0.93, 170, 0.75], [1, 150, 0]]) q.addColorStop(t, `rgba(${v},${v},${v + 4},${a})`); g.fillStyle = q; g.fillRect(0, 0, 256, 256); });
  const blurs = [0, 1].map(() => { const m = pbr({ map: canvasTex(bc, true), transparent: true, depthWrite: false, opacity: 0, roughness: 0.4 }, 'NOAO'); m.userData.layer = 1; return m; }), bg = new THREE.CircleGeometry(0.268, 36).rotateY(PI / 2).translate(0.106, 0, 0);
  const blobG = new THREE.PlaneGeometry(2.7, 5.5).rotateX(-PI / 2), blobM = blobMat(), poolG = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2);
  // LIVE — материалы, которые у каждой машины свои; BIG — детали, заметные издалека, остальное вдали не рисуем
  const LIVE = new Set([M1.paint, M1.roof, M1.drl, M1.beam, M1.tail, M1.stopbar, M1.rev, M1.plate, rimM, tyreM, ...blurs]), BIG = new Set([M1.paint, M1.roof, M1.glass, gloss, carbon, wingM, trim, M1.drl, M1.beam, M1.tail, M1.stopbar, M1.rev, M1.stop, M1.redbowl]);

  make = main => {
    const group = new THREE.Group(), body = new THREE.Group(), wheels = [], node = new THREE.Object3D(), own = new Map(), soft = [], kit = [], wings = [], small = []; group.add(body); scene.add(group);
    const live = m => { if (main || !LIVE.has(m)) return m; if (!own.has(m)) own.set(m, twinOf(m)); return own.get(m); };
    const share = g => { if (main) return g; const q = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(g.attributes)) q.setAttribute(n, n === 'position' || n === 'normal' ? a.clone() : a); q.setIndex(g.index); q.boundingSphere = g.boundingSphere?.clone() ?? null; return q; };      // свои только точки и нормали
    for (const { g, m, role, id, k } of pieces) {
      const o = new THREE.Mesh(share(g), live(m)); o.receiveShadow = role !== 'shadow'; o.layers.set(m.userData.layer || 0); body.add(o); soft.push({ g: o.geometry, ...k });
      if (role === 'kit') kit.push(o); else if (role === 'wing') wings[id] = o; else if (role === 'shadow') { o.castShadow = true; o.layers.set(4); o.frustumCulled = !main; } else if (!BIG.has(m)) small.push(o);
    }
    const wsh = new THREE.Mesh(wingShadow, pieces[pieces.length - 1].m); wsh.castShadow = true; wsh.layers.set(4); body.add(wsh);
    const discs = rims.map(share), rimL = live(rimM), tyreL = live(tyreM), blurL = blurs.map(live), L = Object.fromEntries(['paint', 'roof', 'drl', 'beam', 'tail', 'stopbar', 'rev', 'plate'].map(k => [k, live(M1[k])])), coat = film(); L.paint.own = L.roof.own = coat; let sheet = null;
    const parts = [[tyre, tyreL], [discs[0], rimL], [disc, discM], [cal, calM], [bg, blurL[0]], [bg, blurL[1]]].map(([g, m], k) => { const o = new THREE.InstancedMesh(g, m, k < 4 ? 4 : 2); o.frustumCulled = !main; o.boundingSphere = new THREE.Sphere(V3(0, 0.4, 0), 2.4); o.receiveShadow = true; o.layers.set(m.userData.layer || 0); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(o); return o; });
    for (const [x, z] of WHEELS) { const pivot = new THREE.Object3D(), spin = new THREE.Object3D(); pivot.position.set(x, WHEEL_R, z); pivot.add(spin); wheels.push({ pivot, spin }); }
    // Чем шире машина, тем глубже «тарелка»: обод уходит наружу вместе с шиной, а ступица и тормоза остаются на месте
    let dish = 0; const deepen = (i, d) => { const a = discs[i].attributes.position, P = rimP[i], A = a.array; for (let k = 0; k < P.length; k += 3) A[k] = P[k] - d * (1 - sstep(0.09, 0.243, Math.hypot(P[k + 1], P[k + 2]))) * (P[k] > -0.05 ? 1 : 0); a.needsUpdate = true; discs[i].computeVertexNormals(); };
    const fat = V3(1, 1, 1), flipY = new THREE.Matrix4().makeRotationY(PI), a4 = new THREE.Matrix4(), b4 = new THREE.Matrix4(), c4 = new THREE.Matrix4();
    const sync = () => {
      wheels.forEach(({ pivot, spin }, i) => {
        const s = Math.sign(WHEELS[i][0]); pivot.updateMatrix(); spin.updateMatrix(); a4.multiplyMatrices(pivot.matrix, spin.matrix); if (s < 0) a4.multiply(flipY); parts[2].setMatrixAt(i, c4.makeTranslation(-dish, 0, 0).premultiply(a4)); a4.scale(fat); parts[0].setMatrixAt(i, a4); parts[1].setMatrixAt(i, a4);
        node.position.set((-0.012 - dish) * s, 0.13, i < 2 ? -0.11 : 0.11); node.rotation.set(i < 2 ? -0.7 : 0.7, s < 0 ? PI : 0, 0, 'XYZ'); node.updateMatrix(); parts[3].setMatrixAt(i, b4.multiplyMatrices(pivot.matrix, node.matrix)); b4.copy(pivot.matrix); if (s < 0) b4.multiply(flipY); b4.scale(fat); parts[4 + (i >> 1)].setMatrixAt(i & 1, b4);
      }); for (const p of parts) p.instanceMatrix.needsUpdate = true;
    }; sync();

    // мягкая тень-пятно под днищем: рассеянный свет туда почти не попадает
    const blob = new THREE.Mesh(blobG, blobM); blob.layers.set(1); blob.renderOrder = -1; scene.add(blob);
    // Настоящие лампы в сцене одни — у машины игрока: каждая новая усложнила бы шейдер всей улицы. Свет чужих фар и стоп-сигналов на дороге — два нарисованных пятна
    const pools = main ? [] : [[5.6, 10.5, 7.7, 1], [4.6, 4.2, -3.5, 0]].map(([w, l, z, beam]) => { const o = new THREE.Mesh(poolG, poolMat(beam)); o.scale.set(w, 1, l); o.position.set(0, 0.02, z); o.layers.set(1); blob.add(o); return o; });

    // Тюнинг кузова: сдвигаем готовые точки. Длина прибавляется в двери, капоте и боковине, ширина — в расширителях арок, порогах и губе;
    // сам кузов не раздувается, а фары, колёса, сиденья и зеркала не тянутся. Нормали поворачиваем точно — по производным этого сдвига
    function warp(len, out, ride) {
      const up = 0.007 * Math.min(1, out / 0.01);              // высота кромки накладки над крылом
      for (const { g, P, Q, K, E, S, D, G, feet = Infinity } of soft) {
        const p = g.attributes.position.array, n = g.attributes.normal.array;
        for (let i = 0, j = 0; i < K.length; i++, j += 3) {
          const s = P[j] < 0 ? -1 : 1; p[j] = P[j] + s * (out * K[i] + up * E[i]); p[j + 1] = i < feet ? P[j + 1] : P[j + 1] - ride; p[j + 2] = P[j + 2] + len * S[i];
          let a = Q[j], b = Q[j + 1], c = Q[j + 2]; if (G) { b -= s * a * out * G[i * 2]; c -= s * a * out * G[i * 2 + 1]; } c /= 1 + len * D[i]; const l = Math.hypot(a, b, c) || 1; n[j] = a / l; n[j + 1] = b / l; n[j + 2] = c / l;
        }
        g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
      }
      for (const o of kit) o.visible = out > 0.001;
    }
    const f = V3(), q = new THREE.Quaternion(), tuned = { len: 0, out: 0, ride: 0 }, pipes = [0.387, 0.2705, -0.2705, -0.387].map(x => V3(x, 0.323, -2.42)); warp(0, 0, 0);
    const dir = V3(0, 0, 1), acc = { f: 0, l: 0, v: 0 }, g3 = V3(); let near = true;
    return {
      group, body, wheels, blob, sync, tuned, pipes, dir, acc, yaw: 0,
      // t — настройки, T — числа, которые из них вывела физика: колёса должны стоять там же, где их считает подвеска
      tune(t, T) {
        if (t.len !== tuned.len || T.out !== tuned.out || t.ride !== tuned.ride) { Object.assign(tuned, { len: t.len, out: T.out, ride: t.ride }); warp(t.len, T.out, t.ride); for (const p of pipes) p.set(p.x, 0.323 + t.ride, -2.42 - t.len / 2); }
        wings.forEach((w, i) => { if (w) w.visible = i === t.wing; }); wsh.visible = t.wing > 1; wsh.scale.set(t.wing > 2 ? 1.78 : 1.54, 1, t.wing > 2 ? 0.46 : 0.28); wsh.position.set(0, t.wing > 2 ? 1.44 : 1.3, (t.wing > 2 ? -2.25 : -2.17) - t.len / 2);
        fat.x = t.width / 275; dish = t.wide; deepen(t.rim, dish / fat.x); parts[1].geometry = discs[t.rim]; rimL.color.setHex(RIM_COLORS[t.rimC][1]); tyreL.normalScale.setScalar([1, 1, 0.3, 1.5][t.tr]); blob.scale.set(1 + T.out * 0.8, 1, 1 + t.len / 4.6); body.position.y = t.ride;
        wheels.forEach(({ pivot }, i) => { const s = i & 1 ? -1 : 1, a = t.camber * (i < 2 ? 1 : 0.5) * PI / 180; pivot.rotation.z = s * a; pivot.position.set(T.WH[i][0] - s * Math.sin(a) * 0.24, WHEEL_R, T.WH[i][1]); wheels[i].lift = Math.sin(a) * t.width / 2000 * 0.7; }); sync();
      },
      // Раскраска: s — скин, hex — цвет кузова. Лист под рисунок заводим, только если он есть: у чистой машины не тратится ничего
      paint(q, hex) { if (!sheet) { sheet = makeSheet(main ? 1 : 2); drawSkin(sheet, { items: [] }, hex); coat.tSkin.value = sheet.texture; L.paint.color.set(0xffffff); coat.uTint.value.copy(L.paint.color); } drawSkin(sheet, { items: [q] }, hex, true); },      // кусок мазка, пока его ведут
      wear(s, hex) {
        if (s.items.length) { sheet ||= makeSheet(main ? 1 : 2); drawSkin(sheet, s, hex); } else if (sheet) { sheet.dispose(); sheet = null; } coat.tSkin.value = sheet ? sheet.texture : NONE; L.paint.color.set(sheet ? 0xffffff : hex); coat.uTint.value.copy(L.paint.color); coat.uRoof.value = s.roof;
        const [r, m, c] = SHINE[s.finish]; Object.assign(L.paint, { roughness: r, metalness: m, clearcoat: c }); Object.assign(L.roof, s.roof ? { roughness: Math.min(1, 0.36 * r), metalness: Math.min(1, 0.38 * m), clearcoat: c } : { roughness: 0.42, metalness: 0, clearcoat: 1 }); const v = coat.uShade.value; tone.set(s.shade); v.set(tone.r, tone.g, tone.b, s.finish === 4 ? 1 : 0);
      },
      // ---- кадр: c — состояние машины из физики (своей) или из прогноза по сети (чужой), рисуются они одинаково ----
      pose(c, dt) {
        group.quaternion.copy(c.quat); group.position.copy(c.pos).sub(g3.set(0, ...c.cg).applyQuaternion(group.quaternion)); dir.set(0, 0, 1).applyQuaternion(group.quaternion); this.yaw = Math.atan2(dir.x, dir.z);
        if (dt > 0) { acc.f += (clamp((c.vf - acc.v) / dt, -14, 14) - acc.f) * ease(6, dt); acc.v = c.vf; acc.l += (clamp(c.body.angularVelocity.y * c.vf, -14, 14) - acc.l) * ease(6, dt); }
        body.rotation.set(-acc.f * 0.0022, 0, acc.l * 0.0026); body.position.y = tuned.ride + Math.sin(U.uTime.value * 71) * 0.0009 * (1 + c.throttle);      // крен на пружинах и дрожь мотора
        c.wheels.forEach((w, i) => { const v = wheels[i]; v.pivot.position.y = WHEEL_R + v.lift + w.d; if (i < 2) v.pivot.rotation.y = c.steer; v.spin.rotation.x = (v.spin.rotation.x + w.w * dt) % (PI * 2); });
        sync(); blob.position.set(c.pos.x, groundY(c.pos.x, c.pos.z) + 0.012, c.pos.z); blob.rotation.set(0, this.yaw, 0); this.blur(c.wheels[0].w, c.wheels[2].w);
      },
      show(on, close = true) { group.visible = blob.visible = on; if (near !== close) { near = close; for (const o of small) o.visible = close; } },      // close — рядом с камерой: салон и мелочь видны
      // lamp — яркость фар и габаритов, brake 0…1, rev — задний ход, road — во сколько раз фары соперника высвечивают дорогу
      lights(lamp, brake, rev, road = 0) {
        L.drl.emissiveIntensity = 2.5 + lamp * 7; L.beam.emissiveIntensity = lamp * 12; L.tail.emissiveIntensity = 0.5 + lamp * 1.8 + brake * 10; L.stopbar.emissiveIntensity = brake * 14; L.rev.emissiveIntensity = rev ? 12 : 0; L.plate.emissiveIntensity = lamp * 0.22;
        if (!main) { const [f, t] = pools.map(p => p.material.uniforms), r = lamp * 0.06 + brake * 0.24; f.uC.value.setRGB(0.03 * lamp, 0.028 * lamp, 0.024 * lamp); f.uK.value = road; t.uC.value.setRGB(r, r * 0.05, r * 0.02); pools[0].visible = lamp > 0; pools[1].visible = r > 0; return; }
        group.updateMatrixWorld(); q.copy(group.quaternion); head.position.set(0, 0.62 + tuned.ride, 2.28 + tuned.len / 2).applyMatrix4(group.matrixWorld); f.set(0, -0.072, 1).applyQuaternion(q); head.target.position.copy(head.position).addScaledVector(f, 20); head.target.updateMatrixWorld(); head.intensity = lamp * 420;
        tail.position.set(0, 0.8 + tuned.ride, -2.65 - tuned.len / 2).applyMatrix4(group.matrixWorld); const r = (lamp * 1.2 + brake * 9) * (rev ? 0.25 : 1), w = rev ? 0.8 + lamp * 2 : 0; tail.color.setRGB(r + w, r * 0.023 + w * 0.9, r * 0.007 + w * 0.74); tail.intensity = 1; tail.decay = rev ? 1 : 2;      // один источник на стоп-сигналы и белые фонари заднего хода. Фонарей два, вблизи они светят как полоса: свет слабеет как 1/d, и соседний бампер не выгорает добела
      },
      blur(front, rear) { [front, rear].forEach((w, i) => { blurL[i].opacity = 0.85 * sstep(26, 70, Math.abs(w)); parts[4 + i].visible = blurL[i].opacity > 0.01; }); },
    };
  };
  return make(true);
}
// Пятно света на дороге. uK — во сколько раз ярче становится сам асфальт (так проступают его зерно и трещины), uC — сколько света добавить сверху.
// beam = 1 — расходящийся луч фар, 0 — круглое пятно от фонарей
const poolMat = beam => new THREE.ShaderMaterial({
  uniforms: { uC: { value: new THREE.Color() }, uK: { value: 0 }, uB: { value: beam } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    varying vec2 vUv; uniform vec3 uC; uniform float uK, uB;
    void main() {
      float t = 1.0 - vUv.y, x = abs(vUv.x * 2.0 - 1.0); float cone = smoothstep(1.0, 0.25, x / (0.4 + 0.6 * t)) * smoothstep(0.0, 0.3, t) * smoothstep(1.0, 0.3, t), spot = smoothstep(1.0, 0.0, length(vUv * 2.0 - 1.0));
      float m = mix(spot * spot, cone, uB); gl_FragColor = vec4(uC * m, 1.0 + uK * m);
    }`,
});
function blobMat() {
  const c = draw(128, 256, g => { const d = g.createImageData(128, 256); for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) { const a = Math.max(Math.abs(x - 63.5) / 64 * 1.35 - 0.62, 0), b = Math.max(Math.abs(y - 127.5) / 128 * 2.75 - 2.02, 0), k = clamp(1 - Math.hypot(a, b) / 0.7, 0, 1); d.data[(y * 128 + x) * 4 + 3] = 215 * k * k * (3 - 2 * k); } g.putImageData(d, 0, 0); });
  return new THREE.MeshBasicMaterial({ map: canvasTex(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, fog: false });
}

// ---------------- машины у обочины ----------------
export const parked = [];
export function buildParked() {
  const maps = bodyMaps(PARKED_SHAPES[0]), paint = pbr({ ...maps, clearcoat: 1, clearcoatRoughness: 0.08 }), pane = paintOf(0x0b0d0f), dark = plasticOf(0x101112), alloy = paintOf(0x8f9296), red = plasticOf(0x6d0a0a), clear = plasticOf(0xb8bcc2), wh = plasticOf(0xd5d5cf);
  const colors = [0x8d9196, 0xc9c9c4, 0x14161a, 0x3a3f46, 0x6e1417, 0x1d2f52, 0x5b5f52, 0x9a8f7c].map(h => new THREE.Color(h)), blob = blobMat(), o = new THREE.Object3D();
  // уровни: 0 — вблизи, 1 — дальше 34 м, 2 — только для тени
  const build = (s, lv) => {
    const hi = lv === 0;
    const LOW = 0.2 * PI, uv = (x, y, z, t) => [(z - s.ZR) / (s.ZF - s.ZR), 1 - Math.abs(t - PI / 2) / PI], A = 0.2 * PI, B = 0.262 * PI, WS = s.RF + 0.06, RW = s.RR + 0.05, cz = [WS, RW, s.CZF, s.CZR + 0.35, -0.42, -0.34]; for (let z = s.CZR; z < s.CZF; z += hi ? 0.13 : 0.6) cz.push(z);
    const [skin, under] = loft(s, stations(s, hi ? 0.15 : 1.1, hi ? 6 : 2), ring([40, 14, 10][lv], [-LOW, PI + LOW]), false, (z, t) => t < -LOW || t > PI + LOW ? 1 : 0, 2, uv);
    const [cab, win] = loft(s, [...new Set(cz.map(v => Math.round(v * 1000) / 1000))].sort((a, b) => a - b), ring(hi ? 28 : 16, [0, A, B, PI - B, PI - A, PI]), true, (z, t) => { if (t < 0 || t > PI) return -1; const a = Math.min(t, PI - t); if (a < A) return z < s.CZR + 0.35 || z > -0.42 && z < -0.34 ? 0 : 1; return a < B ? 0 : z > WS || z < RW ? 1 : 0; }, 2, (x, y, z, t) => [(z - s.ZR) / (s.ZF - s.ZR), 0.8]);
    const tyre = lathe(hi ? [[0.2, -0.1], [0.31, -0.1], [0.325, -0.08], [0.325, 0.08], [0.31, 0.1], [0.2, 0.1]] : [[0.325, -0.09], [0.325, 0.09], [0.1, 0.1]], hi ? 18 : 9).rotateZ(PI / 2), hub = lathe(hi ? [[0, 0.07], [0.06, 0.085], [0.17, 0.05], [0.205, 0.095], [0.21, 0.09]] : [[0, 0.09], [0.2, 0.105]], hi ? 10 : 7), q2 = hi ? 6 : 2, r2 = hi ? 2 : 1;
    if (lv === 2) return [[mergeGeometries([skin, under, cab, win, ...s.arches.flatMap(z => [1, -1].map(q => cyl(0.3, 0.3, 0.18, 8).rotateZ(PI / 2).translate(q * (s.w - 0.1), 0.31, z)))]).scale(0.975, 0.985, 0.985), new THREE.MeshBasicMaterial()]];
    return [[mergeGeometries([skin, cab]), paint], ...assemble(() => {
      put(dark, under); put(pane, win); put(dark, box(1.2, 0.3, s.ZF - s.ZR - 0.5), 0, 0.36, 0);
      for (const z of s.arches) for (const q of [1, -1]) { put(dark, tyre, q * (s.w - 0.09), 0.325, z, 0, 0, hi || q < 0 ? 0 : PI); put(alloy, hub, q * (s.w - 0.09), 0.325, z, 0, 0, -q * PI / 2); }
      for (const q of [1, -1]) { put(clear, decalGeometry(s, V3(q * 0.62, s.hood - 0.09, s.ZF - 0.1), V3(-q * Math.sin(0.5), 0, -Math.cos(0.5)), 0.4, 0.13, false, q2, r2, 0.008)); put(red, decalGeometry(s, V3(q * 0.66, s.deck - 0.17, s.ZR + 0.1), V3(-q * Math.sin(0.5), 0, Math.cos(0.5)), 0.36, 0.15, false, q2, r2, 0.008)); put(dark, hi ? box(0.18, 0.11, 0.08, 0.03) : box(0.18, 0.11, 0.08), q * (s.w + 0.07), s.belt + 0.06, s.CZF - 0.4); }
      put(dark, decalGeometry(s, V3(0, s.hood - 0.26, s.ZF), V3(0, 0, -1), 1.15, 0.2, false, hi ? 8 : 2, r2, 0.006)); put(wh, decalGeometry(s, V3(0, s.deck - 0.36, s.ZR), V3(0, 0, 1), 0.52, 0.11, false, 2, 1, 0.012)); put(wh, decalGeometry(s, V3(0, 0.36, s.ZF), V3(0, 0, -1), 0.52, 0.11, false, 2, 1, 0.012));
    })];
  };
  const lists = [[], [], []], m4 = new THREE.Matrix4(), one = V3(1, 1, 1), e = new THREE.Euler(), shades = instances([[new THREE.PlaneGeometry(2.6, 5.4).rotateX(-PI / 2), blob]], PARKED.map(p => [p.x, 0.012, p.z, p.a]), { cast: false, layer: 1, far: 110 }); blob.userData.layer = 1;
  PARKED.forEach((p, id) => lists[Math.floor(p.k * 2.999)].push([p, id]));
  lists.forEach((list, k) => {
    const s = PARKED_SHAPES[k], g = instances(build(s, 0), list.map(([p]) => [p.x, 0, p.z, p.a]), { far: 260, lod: { at: 34, parts: build(s, 1) }, proxy: build(s, 2), tint: (mat, i) => mat === paint ? colors[(list[i][0].k * 977 | 0) % colors.length] : null });
    list.forEach(([p, id], i) => { parked[id] = { hx: s.w + 0.02, hy: s.roof / 2, hz: (s.ZF - s.ZR) / 2, x: p.x, z: p.z, a: p.a, set(pos, quat) { g.set(i, m4.compose(pos, quat, one)); o.position.set(pos.x, 0.012, pos.z); o.rotation.set(0, e.setFromQuaternion(quat, 'YXZ').y, 0); o.updateMatrix(); shades.set(id, o.matrix); } }; });
  });
}
