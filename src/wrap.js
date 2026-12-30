// wrap.js — «плёнка» на кузове: раскраска из skin.js, нарисованная видеокартой на листе-развёртке.
// Лист — пять видов машины: левый бок, правый, сверху, спереди, сзади. Карта высот знает, где на кузове лежит каждая точка листа,
// поэтому кисть и декали считаются в пространстве, а не на листе: мазок переходит с крыла на капот без шва
import * as THREE from 'three';
import { renderer, indexed, V3 } from './core.js';
import { UNIT, UP } from './skin.js';
import { decalAtlas, freeAtlas, textSheet, decalOf, aspect } from './decals.js';

const MM = 0.0024, W = 2048, H = 2336;                       // точка листа — 2,4 мм кузова
const F = [[8, 8, -2.5, 0.1], [8, 552, -2.5, 0.1], [8, 1096, -2.5, -0.99], [8, 1930, -0.99, 0.1], [842, 1930, -0.99, 0.1]], S = [[2032, 536], [2032, 536], [2032, 826], [826, 398], [826, 398]];      // угол вида на листе и что в нём на кузове, м; размер вида
const MAP = [p => [p[2], p[1], p[0]], p => [p[2], p[1], -p[0]], p => [p[2], p[0], p[1]], p => p, p => [p[0], p[1], -p[2]]];      // точка кузова → место на виде и высота навстречу зрителю
const chart = (a, b, c) => { const x = Math.abs(a), z = Math.abs(c); return b > x && b > z ? 2 : x >= z ? a > 0 ? 0 : 1 : c > 0 ? 3 : 4; };

// Место на листе для каждой вершины детали. На границе видов вершина раздваивается: у половинок разные места
export function wrapped(q) {
  const g = indexed(q.g), P = g.attributes.position.array, N = g.attributes.normal.array, I = g.index.array, twin = new Map(), from = [], uv = [], J = [];
  for (let i = 0; i < I.length; i += 3) {
    const n = [0, 1, 2].map(c => N[I[i] * 3 + c] + N[I[i + 1] * 3 + c] + N[I[i + 2] * 3 + c]), c = chart(...n);
    for (let k = 0; k < 3; k++) { const v = I[i + k], key = v * 5 + c; let e = twin.get(key); if (e === undefined) { e = from.length; twin.set(key, e); from.push(v); const [a, b] = MAP[c]([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]); uv.push((F[c][0] + (a - F[c][2]) / MM) / W, (F[c][1] + (b - F[c][3]) / MM) / H); } J.push(e); }
  }
  const o = new THREE.BufferGeometry(), take = (a, s) => { const A = new Float32Array(from.length * s); from.forEach((v, j) => { for (let k = 0; k < s; k++) A[j * s + k] = a[v * s + k]; }); return A; };
  for (const [name, { array, itemSize }] of Object.entries(g.attributes)) o.setAttribute(name, new THREE.BufferAttribute(take(array, itemSize), itemSize)); o.setAttribute('aS', new THREE.Float32BufferAttribute(uv, 2)); o.setIndex(J); return { ...q, g: o, ...(q.ke && { ke: take(q.ke, 2) }) };
}

// ---------------- общее для всех проходов ----------------
const list = (l, f) => l.map(v => `vec${v.length}(${v.map(x => x.toFixed(5)).join(',')})`).join(','), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false;
const COMMON = `precision highp float; precision highp int; const float MM = ${MM}; const vec2 SZ = vec2(${W}.0, ${H}.0); const vec4 F[5] = vec4[5](${list(F)}); const vec2 S[5] = vec2[5](${list(S)});
  vec3 toMap(int c, vec3 p) { return c == 0 ? p.zyx : c == 1 ? vec3(p.zy, -p.x) : c == 2 ? p.zxy : c == 3 ? p : vec3(p.xy, -p.z); }
  vec3 fromMap(int c, vec3 q) { return c == 0 ? q.zyx : c == 1 ? vec3(-q.z, q.y, q.x) : c == 2 ? q.yzx : c == 3 ? q : vec3(q.xy, -q.z); }
  vec2 sheet(int c, vec2 q) { return (F[c].xy + (q - F[c].zw) / MM) / SZ; }`;
const glsl = (vertexShader, fragmentShader, o) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: COMMON + vertexShader, fragmentShader: COMMON + fragmentShader, depthTest: false, depthWrite: false, ...o }), FULL = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
// Рисуем на лист и возвращаем рендереру всё, как было: вызвать могут и посреди кадра
function onto(target, fn) { const old = renderer.getRenderTarget(), auto = renderer.autoClear, keep = renderer.shadowMap.needsUpdate; renderer.autoClear = false; renderer.shadowMap.needsUpdate = false; renderer.setRenderTarget(target); fn(); renderer.setRenderTarget(old); renderer.autoClear = auto; renderer.shadowMap.needsUpdate = keep; }
const draw = (o, m) => { o.material = m; renderer.render(o, eye); };

// ---------------- карта высот ----------------
let shell = null, high = null;                               // shell — кузов без тюнинга, high — карта высот: одна на все машины
export function setShell(parts) {
  const P = [], N = [], U = [], I = []; for (const { P: p, Q: n, uv, index } of parts) { const at = P.length / 3; for (const v of p) P.push(v); for (const v of n) N.push(v); for (const v of uv) U.push(v); for (const i of index) I.push(i + at); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); shell = new THREE.Mesh(g); shell.frustumCulled = false;
}
function heights() {
  if (high) return high; const w = W / 2, h = H / 2, make = depthBuffer => new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, type: THREE.HalfFloatType, depthBuffer, generateMipmaps: false, minFilter: THREE.LinearFilter }); let a = make(true), b = make(false);
  const hole = glsl(FULL, 'out float o; void main() { o = -99.0; }'), side = { side: THREE.DoubleSide, depthTest: true, depthWrite: true };
  // сначала в каждый вид попадает всё, что с этой стороны видно, даже если своё место у него на другом виде: на границах видов рисунок продолжается
  const seen = glsl('uniform int uC; out float vH, vN; void main() { vec3 q = toMap(uC, position); vH = q.z; vN = toMap(uC, normal).z; gl_Position = vec4(sheet(uC, q.xy) * 2.0 - 1.0, -q.z * 0.3, 1.0); }', 'in float vH, vN; out float o; void main() { if (vN < 0.08) discard; o = vH; }', { uniforms: { uC: { value: 0 } }, ...side });
  // потом поверх — то, что лежит именно здесь
  const own = glsl('in vec2 aS; out float vH; void main() { vec2 p = aS * SZ; int c = p.y < 548.0 ? 0 : p.y < 1092.0 ? 1 : p.y < 1926.0 ? 2 : p.x < 838.0 ? 3 : 4; vH = toMap(c, position).z; gl_Position = vec4(aS * 2.0 - 1.0, -vH * 0.3, 1.0); }', 'in float vH; out float o; void main() { o = vH; }', side);
  // и край на несколько точек шире кузова: иначе вдоль арок и проёмов осталась бы ненакрашенная кромка
  const grow = glsl(FULL, 'uniform sampler2D t; out float o; void main() { ivec2 p = ivec2(gl_FragCoord.xy); o = texelFetch(t, p, 0).r; if (o > -50.0) return; float s = 0.0, n = 0.0; for (int i = 0; i < 9; i++) { float v = texelFetch(t, clamp(p + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), ivec2(SZ) / 2 - 1), 0).r; if (v > -50.0) { s += v; n += 1.0; } } o = n > 0.0 ? s / n : -99.0; }', { uniforms: { t: { value: null } } });
  onto(a, () => { renderer.clearDepth(); draw(quad, hole); a.scissorTest = true; F.forEach(([x, y], c) => { a.scissor.set(x / 2, y / 2, S[c][0] / 2, S[c][1] / 2); renderer.setRenderTarget(a); seen.uniforms.uC.value = c; draw(shell, seen); }); a.scissorTest = false; renderer.setRenderTarget(a); renderer.clearDepth(); draw(shell, own); });
  for (let i = 0; i < 4; i++) { grow.uniforms.t.value = a.texture; onto(b, () => draw(quad, grow)); [a, b] = [b, a]; } b.dispose(); for (const m of [hole, seen, own, grow]) m.dispose(); return high = a;
}

// ---------------- кисть и декали ----------------
// Каждый предмет — один экземпляр из пяти прямоугольников, по одному на вид; ненужные виды отбрасывает вершинный шейдер.
// i0: что это (0 — мазок, 1 — распылитель, 2 — декаль, 3 — надпись), радиус, уровень мелкости картинки, резкость края
const STEP = 28, MANY = 2048, data = new THREE.InstancedInterleavedBuffer(new Float32Array(MANY * STEP), STEP).setUsage(THREE.DynamicDrawUsage), stamps = new THREE.Mesh(new THREE.InstancedBufferGeometry()); stamps.frustumCulled = false;
{ const g = stamps.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 3, 4].flatMap(c => [0, 0, c, 1, 0, c, 1, 1, c, 0, 1, c]), 3)); g.setIndex([0, 1, 2, 3, 4].flatMap(c => [0, 1, 2, 0, 2, 3].map(i => i + c * 4))); for (let k = 0; k < 7; k++) g.setAttribute('i' + k, new THREE.InterleavedBufferAttribute(data, 4, k * 4)); }
const VERT = `
  in vec4 i0, i1, i2, i3, i4, i5, i6; uniform sampler2D tH; flat out int vC; flat out vec4 v0, v1, v2, v3, v4, v5, v6;
  bool near(int c, vec3 p, float r) { vec3 q = toMap(c, p); return abs(textureLod(tH, sheet(c, q.xy), 0.0).r - q.z) < r; }
  void main() {
    int c = int(position.z + 0.5); vC = c; v0 = i0; v1 = i1; v2 = i2; v3 = i3; v4 = i4; v5 = i5; v6 = i6; vec2 lo, hi; bool ok;
    if (i0.x < 1.5) { float r = i0.y + 0.006; vec3 a = toMap(c, i1.xyz), b = toMap(c, i2.xyz); lo = min(a.xy, b.xy) - r; hi = max(a.xy, b.xy) + r; r += 0.03; ok = near(c, i1.xyz, r) || near(c, i2.xyz, r) || near(c, (i1.xyz + i2.xyz) * 0.5, r); }
    else { vec3 p = toMap(c, i1.xyz), d = toMap(c, vec3(i1.w, i2.w, i3.w)); vec2 e = abs(toMap(c, i2.xyz).xy) + abs(toMap(c, i3.xyz).xy) + abs(d.xy) * 0.75; lo = p.xy - e; hi = p.xy + e; ok = d.z > -0.4; }
    vec2 m = clamp(mix(lo, hi, position.xy), F[c].zw, F[c].zw + S[c] * MM); gl_Position = ok ? vec4(sheet(c, m) * 2.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const FRAG = `
  uniform sampler2D tH, tDecal, tText; uniform float uK; flat in int vC; flat in vec4 v0, v1, v2, v3, v4, v5, v6; out vec4 o;      // uK — во сколько раз этот лист меньше полного
  float height(vec2 p) { return textureLod(tH, p / SZ, 0.0).r; }
  float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  void main() {
    vec2 px = gl_FragCoord.xy * uK; float h = height(px), a, e = MM * uK; if (h < -50.0) discard; vec3 P = fromMap(vC, vec3(F[vC].zw + (px - F[vC].xy) * MM, h)), col = v5.rgb;
    if (v0.x < 1.5) {
      vec3 b = v2.xyz - v1.xyz, q = P - v1.xyz; float l = dot(b, b), d = length(l > 0.0 ? q - b * clamp(dot(q, b) / l, 0.0, 1.0) : q);
      if (v0.x < 0.5) a = 1.0 - smoothstep(v0.y - e, v0.y + e * 0.3, d);
      else { float k = max(0.0, 1.0 - d / v0.y); a = step(1.0 - k * k * 0.5, hash(floor(P / 0.0024) + v1.xyz * 91.0)) * 0.85; }
    } else {
      vec3 q = P - v1.xyz, D = toMap(vC, vec3(v1.w, v2.w, v3.w)); vec2 u = vec2(dot(q, v2.xyz) / dot(v2.xyz, v2.xyz), dot(q, v3.xyz) / dot(v3.xyz, v3.xyz)), r = vec2(length(v2.xyz), length(v3.xyz)); if (abs(dot(q, vec3(v1.w, v2.w, v3.w))) > 0.75) discard;
      vec4 s = vec4(height(px + vec2(5.0, 0.0)), height(px - vec2(5.0, 0.0)), height(px + vec2(0.0, 5.0)), height(px - vec2(0.0, 5.0))); s = mix(s, vec4(h), lessThan(s, vec4(-50.0))); float face = dot(normalize(vec3((s.yw - s.xz) / (10.0 * MM), 1.0)), D);
      vec2 rim = clamp((1.0 - abs(u)) * r / e + 0.5, 0.0, 1.0), at = v4.xy + vec2(u.x * 0.5 + 0.5, 0.5 - u.y * 0.5) * v4.zw; vec4 t = v0.x < 2.5 ? textureLod(tDecal, at, v0.z) : textureLod(tText, at, v0.z);
      a = clamp((t.a - 0.5) * v0.w + 0.5, 0.0, 1.0) * rim.x * rim.y * smoothstep(0.1, 0.24, face); t.rgb /= max(t.a, 1e-3); col = mix(mix(col, v6.rgb, clamp(t.g, 0.0, 1.0)), vec3(0.86), clamp(t.r, 0.0, 1.0)) * (1.0 - clamp(t.b, 0.0, 1.0) * 0.985);
    }
    if (a < 0.004) discard; o = vec4(col * a, a);
  }`;
const U = { tH: { value: null }, tDecal: { value: null }, tText: { value: null }, uK: { value: 1 } }, mode = alpha => glsl(VERT, FRAG, { uniforms: U, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: alpha, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
const lay = mode(THREE.OneFactor), wipe = mode(THREE.ZeroFactor), base = glsl(FULL, 'uniform vec3 uC; out vec4 o; void main() { o = vec4(uC, 0.0); }', { uniforms: { uC: { value: new THREE.Color() } } }), nothing = new THREE.Object3D();
const c1 = new THREE.Color(), c2 = new THREE.Color(), R = V3(), T = V3(), N3 = V3(), Y = V3(0, 1, 0);

// Оси декали: R — вправо, T — вверх, если смотреть на неё снаружи. На капоте надпись читается от встречных, на крыше и багажнике — сзади, оттуда смотрит камера
export const side = q => Math.abs(q.n[1]) < 0.8 ? 0 : q.p[2] > 0.35 ? 1 : 2; const UPS = [Y, V3(0, 0, -1), V3(0, 0, 1)];
export function axes(q) {
  N3.set(...q.n); const up = UPS[side(q)]; R.crossVectors(up, N3).normalize(); T.crossVectors(N3, R); const c = Math.cos(q.a), s = Math.sin(q.a), h = q.s / 2, w = h * aspect(q) * q.w;
  return { r: V3().addScaledVector(R, c).addScaledVector(T, s).multiplyScalar(w), t: V3().addScaledVector(T, c).addScaledVector(R, -s).multiplyScalar(h), n: N3.clone(), p: V3(...q.p) };
}
export const NONE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1); NONE.needsUpdate = true;      // машина без рисунка: белый лист, на котором ничего нет
export const makeSheet = k => Object.assign(new THREE.WebGLRenderTarget(W / k, H / k, { colorSpace: THREE.SRGBColorSpace, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 }), { k });

let idle = 0;                                                // полминуты ничего не рисовали — лист декалей уходит из видеопамяти, понадобится — загрузится снова
// Нарисовать раскраску заново целиком. paint — цвет кузова: он ложится первым, его же возвращает ластик. more — не с начала, а поверх того, что уже есть
export function drawSkin(rt, skin, paint, more = false) {
  const A = data.array, texts = skin.items.filter(q => q.t !== undefined), sheet = texts.length ? textSheet(texts) : null, { cells, tex, px } = decalAtlas(); let n = 0, rub = false; U.tH.value = heights().texture; U.tDecal.value = tex; U.tText.value = sheet ? sheet.tex : NONE; U.uK.value = rt.k; c1.set(paint); base.uniforms.uC.value.copy(c1); const body = c1.clone();
  const flush = () => { if (!n) return; data.clearUpdateRanges(); data.addUpdateRange(0, n * STEP); data.needsUpdate = true; stamps.geometry.instanceCount = n; draw(stamps, rub ? wipe : lay); n = 0; };
  const put = (erase, ...v) => { if (erase !== rub || n === MANY) { flush(); rub = erase; } A.set(v, n * STEP); n++; };
  onto(rt, () => {
    rt.texture.generateMipmaps = false; if (!more) draw(quad, base);
    for (const q of skin.items) for (const m of q.m ? [1, -1] : [1]) {
      if (q.k) {                                             // мазок: отрезки с круглыми концами, у распылителя — облачка вдоль пути
        const er = q.b === 2, c = er ? body : c2.setHex(q.c), spray = q.b === 1, seg = (a, b) => put(er, spray ? 1 : 0, q.r, 0, 0, a[0] * m, a[1], a[2], 0, b[0] * m, b[1], b[2], 0, 0, 0, 0, 0, 0, 0, 0, 0, c.r, c.g, c.b, 0, 0, 0, 0, 0); let last = null, lone = false;
        for (let i = 0; i <= q.k.length; i += 3) { const end = i === q.k.length || q.k[i] === UP, p = end ? null : [q.k[i] / UNIT, q.k[i + 1] / UNIT, q.k[i + 2] / UNIT]; if (last && lone && (end || spray)) seg(last, last); if (p && last) { if (spray) { const d = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]), s = Math.ceil(d / (q.r * 0.3)); for (let j = 1; j <= s; j++) { const x = last.map((v, k) => v + (p[k] - v) * j / s); seg(x, x); } } else seg(last, p); lone = false; } else lone = !!p; last = p; }
      } else {
        const { p, r, t, n: d } = axes(q), i = q.t !== undefined ? texts.indexOf(q) : -1, D = decalOf(q.d), cell = i < 0 ? cells[q.d] : sheet.cells[i], [w, h] = i < 0 ? [cell[2] * px, cell[3] * px] : [cell[2] * sheet.w, cell[3] * sheet.h], size = (w / r.length() + h / t.length()) / 4, lod = Math.log2(size * MM * rt.k), f = D.read ? m : 1;      // точек картинки на точку листа
        c1.setHex(q.c[0]); c2.setHex(q.c[1]); put(false, i < 0 ? 2 : 3, 0, Math.max(0, lod), Math.min(6, Math.max(1, 2 ** -lod)), p.x * m, p.y, p.z, d.x * m, r.x * m * f, r.y * f, r.z * f, d.y, t.x * m, t.y, t.z, d.z, ...cell, c1.r, c1.g, c1.b, 0, c2.r, c2.g, c2.b, 0);
      }
    }
    flush(); rt.texture.generateMipmaps = true; renderer.render(nothing, eye);                       // пустой проход: уменьшенные копии листа нужны только после последнего штриха
  }); sheet?.tex.dispose(); clearTimeout(idle); idle = setTimeout(freeAtlas, 30000);
}

// Перед общей игрой: шейдеры, карта высот и лист декалей готовятся заранее, иначе первый же раскрашенный соперник дал бы рывок на ходу
export function warmWrap() { const t = makeSheet(32), n = [1, 0, 0]; drawSkin(t, { items: [{ d: 'star', p: [0.9, 0.6, 0], n, a: 0, s: 0.3, w: 1, c: [0, 0], m: 0 }, { b: 2, c: 0, r: 0.02, m: 0, k: Int16Array.of(1800, 1200, 0) }] }, 0); t.dispose(); }

// ---------------- куда на кузове показывает мышь ----------------
// Снимок машины, где вместо цвета записано место на кузове без тюнинга. Пока камера стоит, одного снимка хватает на весь мазок
const pick = { rt: null, a: null, w: 0, h: 0 }; let spot = null;
export const forget = () => { pick.rt?.dispose(); pick.rt = pick.a = null; };      // вышли из гаража — снимок больше не нужен
export function shoot(car, camera) {
  const w = 960, h = Math.max(2, Math.round(w / camera.aspect)); if (!pick.rt || pick.h !== h) { pick.rt?.dispose(); pick.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }); Object.assign(pick, { w, h, a: new Float32Array(w * h * 4) }); }
  const place = `\n#ifdef USE_INSTANCING\n mat4 m = modelViewMatrix * instanceMatrix;\n#else\n mat4 m = modelViewMatrix;\n#endif\n gl_Position = projectionMatrix * m * vec4(position, 1.0);`;
  spot ||= { skin: glsl(`in vec2 aS; out vec2 vS; void main() { vS = aS; ${place} }`, 'uniform sampler2D tH; in vec2 vS; out vec4 o; void main() { vec2 p = vS * SZ; int c = p.y < 548.0 ? 0 : p.y < 1092.0 ? 1 : p.y < 1926.0 ? 2 : p.x < 838.0 ? 3 : 4; o = vec4(fromMap(c, vec3(F[c].zw + (p - F[c].xy) * MM, textureLod(tH, vS, 0.0).r)), 1.0); }', { uniforms: { tH: U.tH }, depthTest: true, depthWrite: true }), rest: glsl(`void main() { ${place} }`, 'out vec4 o; void main() { o = vec4(0.0); }', { depthTest: true, depthWrite: true, side: THREE.DoubleSide }) };
  U.tH.value = heights().texture; const swap = [], cam = camera.clone(); cam.layers.set(0); cam.layers.enable(1); car.updateMatrixWorld(true); car.traverse(o => { if (o.isMesh) { swap.push([o, o.material]); o.material = o.geometry.attributes.aS ? spot.skin : spot.rest; } }); const old = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  onto(pick.rt, () => { renderer.setClearColor(0, 0); renderer.clear(); renderer.render(car, cam); renderer.readRenderTargetPixels(pick.rt, 0, 0, pick.w, pick.h, pick.a); }); renderer.setClearColor(old, alpha); for (const [o, m] of swap) o.material = m;
}
const cell = (i, j) => { if (i < 0 || j < 0 || i >= pick.w || j >= pick.h) return null; const k = (j * pick.w + i) * 4, a = pick.a; return a[k + 3] > 0.5 ? [a[k], a[k + 1], a[k + 2]] : null; };
// u, v — место на экране от 0 до 1, v сверху вниз. Вернёт точку кузова или null, если там не краска
export function touch(u, v) {
  if (!pick.a) return null; const x = u * pick.w - 0.5, y = (1 - v) * pick.h - 0.5, i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, q = [cell(i, j), cell(i + 1, j), cell(i, j + 1), cell(i + 1, j + 1)], c = q[(f > 0.5 ? 1 : 0) + (g > 0.5 ? 2 : 0)]; if (!c) return null;
  if (q.some(p => !p || Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 0.05)) return c; return c.map((_, k) => (q[0][k] * (1 - f) + q[1][k] * f) * (1 - g) + (q[2][k] * (1 - f) + q[3][k] * f) * g);
}
// Куда смотрит кузов вокруг этого места: по точкам пошире, чтобы декаль не поворачивалась на каждом стыке панелей
export function facing(u, v, eyeAt) {
  const c = touch(u, v), n = V3(), a = V3(), b = V3(); if (!c) return null; for (const r of [5, 12, 22]) { const l = [0, 1, 2, 3, 4, 5, 6, 7].map(k => { const p = touch(u + Math.cos(k * Math.PI / 4) * r / pick.w, v + Math.sin(k * Math.PI / 4) * r / pick.h); return p && Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < r * 0.03 ? p : null; }); for (let k = 0; k < 8; k++) { const p = l[k], q = l[(k + 2) % 8]; if (p && q) n.add(a.set(...p).sub(b.set(...c)).cross(V3(...q).sub(b)).normalize()); } }
  if (n.length() < 0.1) return null; n.normalize(); if (eyeAt && n.dot(a.copy(eyeAt).sub(b.set(...c))) < 0) n.negate(); return { p: c, n: n.toArray() };
}
