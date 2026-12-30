// core.js — утилиты, настройки качества, рендер и сборка геометрии города
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

import { clamp, lerp, TAU, V3, sstep, rng, R, rnd, pick } from './util.js';
export * from './util.js';

export const $ = id => document.getElementById(id);

export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('drift.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('drift.' + k, JSON.stringify(v)); } catch { /* хранилище недоступно */ } },
};

// px — сколько пикселей рисуем: на экранах с высокой плотностью это важнее любых других настроек
export const QUALITY = {
  low:    { px: 0.75e6, msaa: 0, ao: 8,  vol: 8,  volDiv: 4, refl: 0.33, lamp: 512,  far: 4096, smoke: 160, drops: 5000 },
  medium: { px: 1.25e6, msaa: 2, ao: 10, vol: 12, volDiv: 3, refl: 0.38, lamp: 1024, far: 5120, smoke: 260, drops: 9000 },
  high:   { px: 2.3e6,  msaa: 4, ao: 14, vol: 20, volDiv: 2, refl: 0.5,  lamp: 1024, far: 6144, smoke: 320, drops: 12000 },
};
export const opt = {
  q: store.get('q', 'medium'), vol: store.get('vol', 0.8), time: store.get('time', 'evening'), rain: store.get('rain', false),
  paint: store.get('paint', 0), cam: store.get('cam', 0), assist: store.get('assist', 1),
};
export let Q = QUALITY[opt.q] || QUALITY.medium;
export function setQuality(q) { opt.q = q; Q = QUALITY[q]; store.set('q', q); }

export const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;      // применяет OutputPass в конце цепочки
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;                   // тени обновляем один раз за кадр, вручную
renderer.setPixelRatio(1);

export const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x9aa0a8, 0.004);
// слой 0 — всё твёрдое (участвует в SSAO), 1 — небо, стекло, наклейки, провода, 2 — дым и дождь, 3 — листва
export const camera = new THREE.PerspectiveCamera(58, 1, 0.12, 900);
for (const l of [1, 2, 3, 7]) camera.layers.enable(l);             // 7 — невидимые «заслонки» домов: см. flush()

// полоса загрузки; setTimeout, а не rAF: загрузка не должна вставать, если окно свернули
export async function tick(text, f) { performance.mark(text); $('stage').textContent = text; $('bar').firstElementChild.style.width = f * 100 + '%'; await new Promise(r => setTimeout(r, 0)); }

// ---------------- сборка геометрии ----------------
// put() складывает детали в кучи по материалу. В конце каждая куча — один меш на весь город, а самые тяжёлые
// делятся на четыре четверти 448×448 м, чтобы отсечение убирало то, что за спиной камеры. Мельче резать невыгодно:
// игра упирается в процессор, и лишний вызов отрисовки дороже лишних десяти тысяч треугольников.
const CHUNK = 448, HEAVY = 60000;
let batch = new Map(), BASE = new THREE.Matrix4();
export const at = (x, y, z, ry, fn) => { const old = BASE; BASE = old.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z)); fn(); BASE = old; };
export const basePoint = (x, y, z) => V3(x, y, z).applyMatrix4(BASE);
export const indexed = g => { if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)); return g; };   // общие вершины видеокарта считает один раз
export function put(mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = indexed(geo.clone()); g.clearGroups(); g.morphAttributes = {};
  if (mat.tint) { const c = mat.tint, n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); mat = mat.base; }   // один материал на все цвета краски
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z).premultiply(BASE));
  const p = g.attributes.position, size = mat.userData.fine || CHUNK, key = Math.floor(p.getX(0) / size) + '|' + Math.floor(p.getZ(0) / size);
  if (!batch.has(mat)) batch.set(mat, new Map());
  const m = batch.get(mat); if (!m.has(key)) m.set(key, []); m.get(key).push(g);
}
export const mesh = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; };
// Порядок важен для скорости: сначала «заслонки» — дома без цвета, только в буфер глубины (их всего 5 тысяч
// треугольников), потом мелочь, фасады, земля и в конце небо. Закрытые домами пиксели тяжёлый шейдер уже не считает.
const fine = [], veil = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
export function flush(to = scene) {
  for (const [mat, chunks] of batch) {
    const u = mat.userData, all = [...chunks.values()], tris = all.flat().reduce((n, g) => n + g.index.count / 3, 0);
    for (const l of u.fine || tris > HEAVY ? all : [all.flat()]) {
      const m = mesh(mergeGeometries(l), mat, u.cast !== false); m.matrixAutoUpdate = false; m.renderOrder = u.order || 0; if (u.layer) m.layers.set(u.layer); to.add(m); l.forEach(g => g.dispose());
      if (u.fine) { m.geometry.computeBoundingSphere(); const { center: c, radius } = m.geometry.boundingSphere; fine.push({ m, x: c.x, z: c.z, r: radius, d: 0 }); }
      if (u.veil) { const v = new THREE.Mesh(m.geometry, veil); v.matrixAutoUpdate = false; v.renderOrder = -10; v.layers.set(7); to.add(v); }
    }
  }
  batch = new Map(); return to;
}
// собрать предмет отдельно: вернёт список [геометрия, материал] для инстансинга
export function assemble(fn) {
  const old = [batch, BASE]; batch = new Map(); BASE = new THREE.Matrix4(); fn();
  const out = [...batch].map(([mat, ch]) => [mergeGeometries([...ch.values()].flat()), mat]); [batch, BASE] = old; return out;
}
// Одинаковые предметы: один InstancedMesh на деталь. Копии в буфере стоят по порядку удаления от камеры, поэтому проходу
// достаточно сказать «сколько»: карта теней фонаря берёт пять ближних копий, главный кадр — сотню, а буфер не переписывается.
// list: [x, y, z, поворот по y, масштаб, наклон]; prop — отбрасывает тень в ближнюю карту и от фонарей (слой 4);
// lod { at, parts } — упрощённая модель дальше at метров; proxy — грубая модель только для теней; hide — не рисовать у самой камеры.
// Наборы: near и mid — подробная и простая модели в поле зрения, echo — простая со всех сторон (для отражений на кузове), all — тени
const groups = [], view = { x: 1e9, z: 0, yaw: 0, half: 0, close: 0 };
export function instances(parts, list, { cast = true, layer = 0, prop = false, far = 400, hide = 0, tint, lod, proxy } = {}) {
  const n = list.length, o = new THREE.Object3D(), g = { n, far, hide, lod, r: 0, base: new Float32Array(n * 16), d: new Float32Array(n), ids: Array.from({ length: n }, (_, i) => i), dirty: true, sets: [] };
  const make = (kind, list3, shade) => {
    const buf = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(THREE.DynamicDrawUsage), set = { kind, buf, n, meshes: [], tint: [], dist: new Float32Array(n) }; g.sets.push(set);
    for (const [geo, mat] of list3) {
      const m = new THREE.InstancedMesh(geo, mat, 0); m.renderOrder = -1; m.instanceMatrix = buf; m.count = n; m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = shade && mat.userData.cast !== false;
      if (kind === 'all') m.layers.set(4); else { m.layers.set(mat.userData.layer || layer); if (prop && m.castShadow) m.layers.enable(4); }
      if (tint?.(mat, 0)) { const c = new Float32Array(n * 3); for (let i = 0; i < n; i++) tint(mat, i).toArray(c, i * 3); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); m.renderOrder = -1.1; set.tint.push([m.instanceColor, c]); }
      set.meshes.push(m); scene.add(m); geo.computeBoundingSphere(); g.r = Math.max(g.r, geo.boundingSphere.radius + Math.hypot(geo.boundingSphere.center.x, geo.boundingSphere.center.z));
    }
  };
  make('near', parts, cast && !proxy); if (lod) { make('mid', lod.parts, false); make('echo', lod.parts, false); } if (proxy) make('all', proxy, true);
  g.set = (i, m) => { m.toArray(g.base, i * 16); g.dirty = true; };
  list.forEach((v, i) => { o.position.set(v[0], v[1], v[2]); o.rotation.set(v[5] || 0, v[3] || 0, 0); o.scale.setScalar(v[4] ?? 1); o.updateMatrix(); g.set(i, o.matrix); });
  groups.push(g); return g;
}
// Двойник материала с теми же шейдерами. Обычный clone() теряет всё, что добавляет pbr(): свои defines и правку кода
export const twinOf = m => Object.assign(m.clone(), { defines: { ...m.defines }, onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey });
// Обычные меши, копии и копии со своим цветом — это три разные программы. Если материал у них общий, three выбирает между ними заново
// в каждом проходе. Поэтому у каждого вида копий свой двойник материала, а в карте теней — собственный материал глубины
export function splitShared() {
  const plain = new Set(), kinds = new Map(), depth = [0, 1].map(() => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })), copies = []; scene.traverse(o => { if (o.isInstancedMesh) copies.push(o); else if (o.isMesh) plain.add(o.material); });
  for (const o of copies) {
    const m = o.material, c = o.instanceColor ? 1 : 0; if (o.castShadow && !m.alphaTest) o.customDepthMaterial = depth[c];
    if (!kinds.has(m)) kinds.set(m, []); const k = kinds.get(m); k[c] ||= plain.has(m) || k[1 - c] ? twinOf(m) : m; o.material = k[c];
  }
}
// Ближе m метров подробную модель берут и проходы «со всех сторон»: в зеркале заднего вида соседняя машина стоит вплотную
export function closeUp(m) { if (view.close === m) return; view.close = m; for (const g of groups) if (g.lod) g.dirty = true; }
// За метр пути порядок почти не меняется, поэтому хватает сортировки вставками: она проходит список один раз
const order = (ids, d) => { for (let i = 1; i < ids.length; i++) { const v = ids[i], k = d[v]; let j = i - 1; for (; j >= 0 && d[ids[j]] > k; j--) ids[j + 1] = ids[j]; ids[j + 1] = v; } };
// Буферы переписываем, только когда камера проехала метр, повернулась на 3° или предмет сдвинули
export function sortCrowd(cam) {
  const e = cam.matrixWorld.elements, x = e[12], z = e[14], yaw = Math.atan2(-e[8], -e[10]), ty = Math.tan(cam.fov * Math.PI / 360), half = Math.min(1.5, Math.atan2(ty * cam.aspect, Math.max(0.05, Math.hypot(e[8], e[10]) - ty * Math.abs(e[9]))) + 0.1);
  const turned = Math.abs(Math.atan2(Math.sin(yaw - view.yaw), Math.cos(yaw - view.yaw))) > 0.055 || Math.abs(half - view.half) > 0.03, moved = Math.hypot(x - view.x, z - view.z) > 1; if (moved || turned) Object.assign(view, { x, z, yaw, half }); if (moved) for (const f of fine) f.d = Math.hypot(f.x - x, f.z - z) - f.r;
  const fx = Math.sin(view.yaw), fz = Math.cos(view.yaw);
  for (const g of groups) {
    if (!g.dirty && !moved && !(turned && g.lod)) continue; const { n, d, ids, base } = g; if (moved || g.dirty) { for (let i = 0; i < n; i++) d[i] = Math.hypot(base[i * 16 + 12] - view.x, base[i * 16 + 14] - view.z); order(ids, d); } const all = moved || g.dirty; g.dirty = false; const close = g.lod ? Math.min(view.close, g.lod.at) : 0;
    for (const s of g.sets) {
      const eye = g.lod && (s.kind === 'near' || s.kind === 'mid'), A = s.buf.array; if (!all && !eye) continue; s.n = 0;
      for (let k = 0; k < n; k++) {
        const i = ids[k], q = i * 16, D = d[i], own = D < close && D >= g.hide; if (D > g.far) break; if (own && s.kind === 'echo') continue;      // дальше far копии не рисует ни один проход
        if (eye) { if (D < g.hide || (D < g.lod.at) !== (s.kind === 'near')) continue; const r = own ? 1e9 : g.r + 1, dx = base[q + 12] - view.x, dz = base[q + 14] - view.z; if (D > r && Math.abs(Math.atan2(dx * fz - dz * fx, dx * fx + dz * fz)) > view.half + Math.asin(r / D)) continue; }
        const c = s.n++, w = c * 16; s.dist[c] = D; for (let j = 0; j < 16; j++) A[w + j] = base[q + j]; for (const [at, col] of s.tint) for (let j = 0; j < 3; j++) at.array[c * 3 + j] = col[i * 3 + j];
      }
      if (s.n) for (const at of [s.buf, ...s.tint.map(t => t[0])]) { at.clearUpdateRanges(); at.addUpdateRange(0, s.n * at.itemSize); at.needsUpdate = true; }      // видеокарте отправляем только занятую часть
    }
  }
}
export function setPass(R = 1e9, small = 190, cube = false) {              // R — радиус прохода вокруг камеры, м; small — предел для мелочи на фасадах
  const f = Math.min(R, small); for (const q of fine) q.m.visible = q.d < f;
  for (const g of groups) { const r = Math.min(R, g.far); for (const s of g.sets) { const l = s.kind === 'all' || !g.lod || (s.kind === 'echo') === cube ? r : s.kind === 'near' ? Math.min(r, view.close, g.lod.at) : 0; let c = 0; for (let hi = s.n; c < hi;) { const i = (c + hi) >> 1; if (s.dist[i] <= l) c = i + 1; else hi = i; } for (const m of s.meshes) { m.count = c; m.visible = c > 0; } } }
}

// Координаты текстуры берём из размеров в метрах, чтобы зерно материала везде было одного масштаба
export function planarUV(g, tile = 1) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2), a = R(), b = R();
  for (let i = 0; i < p.count; i++) { const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i)), side = ny >= nx && ny >= nz ? 0 : nx >= nz ? 1 : 2; uv[i * 2] = (side === 1 ? p.getZ(i) : p.getX(i)) / tile + a; uv[i * 2 + 1] = (side ? p.getY(i) : p.getZ(i)) / tile + b; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
export const box = (w, h, d, r = 0, tile = 1) => r ? mergeVertices(planarUV(new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.49, h * 0.49, d * 0.49)), tile)) : planarUV(new THREE.BoxGeometry(w, h, d), tile);
export function cyl(r1, r2, h, seg = 12, tile = 1, open = false) { const g = new THREE.CylinderGeometry(r1, r2, h, seg, 1, open), uv = g.attributes.uv, a = Math.max(1, Math.round(TAU * Math.max(r1, r2) / tile)); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * a, uv.getY(i) * h / tile); return g; }
export const lathe = (pts, seg = 20) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), seg);
export const wire = (pts, r, n = 12, s = 4) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => p.isVector3 ? p : V3(...p))), n, r, s);
const UP = V3(0, 1, 0);
export function rod(mat, a, b, r1, r2 = r1, seg = 6, open = false) { const A = V3(...a), B = V3(...b), d = B.clone().sub(A), l = d.length(), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())); A.add(B).multiplyScalar(0.5); put(mat, cyl(r2, r1, l, seg, 1, open), A.x, A.y, A.z, e.x, e.y, e.z); }
export const geoOf = (p, n, u, idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); if (n) g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); if (idx) g.setIndex(idx); if (!n) g.computeVertexNormals(); return g; };

// Профиль [вынос, высота], протянутый вдоль ломаной: бордюры, карнизы, цоколи. Точки идут слева направо,
// если смотреть с улицы, поэтому наружу смотрит вектор (−dz, dx)
export function sweep(pts, profile, { closed = false, tile = 1, smooth = false } = {}) {
  const n = pts.length, segs = closed ? n : n - 1, N = [], M = [], pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i < segs; i++) { const a = pts[i], b = pts[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; N.push([-(b[1] - a[1]) / l, (b[0] - a[0]) / l, l]); }
  for (let i = 0; i < n; i++) { const a = N[closed ? (i + segs - 1) % segs : Math.max(0, i - 1)], b = N[closed ? i : Math.min(segs - 1, i)], k = 1 + Math.max(-0.6, a[0] * b[0] + a[1] * b[1]); M.push([(a[0] + b[0]) / k, (a[1] + b[1]) / k]); }
  let u0 = 0;
  for (let i = 0; i < segs; i++) {
    const a = pts[i], j = (i + 1) % n, b = pts[j], [nx, nz, l] = N[i], u1 = u0 + l; let v0 = 0;
    for (let k = 0; k < profile.length - 1; k++) {
      const [o0, y0] = profile[k], [o1, y1] = profile[k + 1], L = Math.hypot(o1 - o0, y1 - y0) || 1, no = (y1 - y0) / L, ny = -(o1 - o0) / L, v1 = v0 + L;
      const P = (c, m, o, y) => [c[0] + m[0] * o, y, c[1] + m[1] * o], q = [P(a, M[i], o0, y0), P(b, M[j], o0, y0), P(b, M[j], o1, y1), P(a, M[i], o1, y1)], w = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      const nn = m => { if (!smooth) return [nx * no, ny, nz * no]; const s = Math.hypot(...m) || 1; return [m[0] / s * no, ny, m[1] / s * no]; }, na = nn(M[i]), nb = nn(M[j]), e = [na, nb, nb, na];
      const v = pos.length / 3; idx.push(v, v + 1, v + 2, v, v + 2, v + 3); for (let c = 0; c < 4; c++) { pos.push(...q[c]); nor.push(...e[c]); uv.push(w[c][0] / tile, w[c][1] / tile); }
      v0 = v1;
    }
    u0 = u1;
  }
  return geoOf(pos, nor, uv, idx);
}
