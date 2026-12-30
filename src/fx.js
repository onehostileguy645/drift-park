// fx.js — дым, следы шин, искры, пыль в воздухе, листопад и дождь. Процессор записывает только рождение частицы,
// а полёт, рост и освещение считает видеокарта в вершинном шейдере
import * as THREE from 'three';
import { V3, clamp, sstep, TAU, rng } from './util.js';
import { scene, camera, Q } from './core.js';
import { U, GI_GLSL, FAR_GLSL } from './materials.js';
import { TEX, canvas, canvasTex } from './textures.js';
import { VU, VIEW_GLSL } from './post.js';
import { sun, head, tail, now, nearLamps } from './light.js';
import { WHEEL_R } from './tuning.js';

const v3 = () => ({ value: V3() });
const X = { ...VU, tGI: U.tGI, uSky: U.uSky, tFar: U.tFar, uFarM: U.uFarM, uFarS: U.uFarS, tSunD: U.tSunD, mSun: { value: sun.shadow.matrix }, uTime: U.uTime, uPx: U.uPx, uSunW: U.uSunW, uSunC: v3(), uLampC: v3(), lP: { value: nearLamps }, hP: v3(), hD: v3(), hC: v3(), tP: v3(), tC: v3(), uFogD: { value: 0 }, uCam: v3(), uCamV: v3(), uDens: { value: 1 }, tPuff: { value: null }, tLeaf: { value: null } };

// Свет в точке воздуха: запечённый рассеянный, солнце с тенями, фонари, фары и стоп-сигналы
const LIGHT = `
  ${GI_GLSL} ${FAR_GLSL}
  uniform highp sampler2DShadow tSunD; uniform mat4 mSun; uniform vec3 uSunW, uSunC, uLampC, lP[6], hP, hD, hC, tP, tC, uCam; uniform float uTime, uFogD;
  float sunAt(vec3 p) { vec3 c = (mSun * vec4(p, 1.0)).xyz; vec2 e = abs(c.xy * 2.0 - 1.0); return farAt(p) * (max(e.x, e.y) > 0.98 ? 1.0 : texture(tSunD, c - vec3(0.0, 0.0, 0.0015))); }
  vec3 airLight(vec3 p, float sunK) {
    vec3 V = normalize(p - uCam), L = giIrr(p + vec3(0.0, 0.6, 0.0), vec3(0.0, 1.0, 0.0)) * 0.7 + giIrr(p, -V) * 0.5; L += uSunC * sunAt(p) * (0.3 + sunK * pow(max(dot(V, uSunW), 0.0), 6.0));
    for (int i = 0; i < 6; i++) { vec3 d = p - lP[i]; float d2 = dot(d, d) + 1.0; L += uLampC * smoothstep(0.25, 0.8, -d.y * inversesqrt(d2)) / d2 * 0.5; }
    vec3 d = p - hP; float d2 = dot(d, d); L += hC * smoothstep(0.84, 0.99, dot(d, hD) * inversesqrt(d2 + 1e-3)) / (d2 + 6.0) * 0.4; d = p - tP; L += tC / (dot(d, d) + 0.35) * 0.35; return L * 0.3183;
  }`;
const mat = (o) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, ...o, uniforms: { ...X, ...o.uniforms } });
const quads = (n, attrs, usage) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n; for (const [k, s, f] of attrs) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * s), s); if (f) for (let i = 0; i < a.array.length; i++) a.array[i] = f(i); if (usage) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); } return g; };
const add = (g, m, order = 0) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.layers.set(2); o.renderOrder = order; scene.add(o); return o; };
// Кольцевой буфер частиц: новая ложится на место самой старой. limit(k) — сколько мест занято: лишние видеокарта не считает
function pool(max, attrs, m, order) { const g = quads(max, attrs, true), o = add(g, m, order); g.attributes.aP.array.fill(-1e3); let i = 0, n = max; return { mesh: o, limit(k) { g.instanceCount = n = Math.min(max, k); i %= n; }, emit(...v) { attrs.forEach(([k, s], j) => { const a = g.attributes[k]; a.array.set(v[j], i * s); a.addUpdateRange(i * s, s); a.needsUpdate = true; }); i = (i + 1) % n; } }; }

function puffs() {                                           // четыре клуба дыма: шар, изъеденный шумом
  const { A, C, G } = TEX.fields, n = 256, c = canvas(n * 2), g = c.getContext('2d'), d = g.createImageData(n * 2, n * 2);
  for (let y = 0; y < n * 2; y++) for (let x = 0; x < n * 2; x++) { const u = (x % n + 0.5) / n * 2 - 1, v = (y % n + 0.5) / n * 2 - 1, p = (y * 2 % 1024) * 1024 + x * 2 % 1024, r = Math.hypot(u, v), f = A[p] * 0.55 + C[p] * 0.3 + G[p] * 0.15, a = sstep(0.98, 0.1, r + (f - 0.5) * 1.1) * sstep(1, 0.72, r), q = (y * n * 2 + x) * 4; d.data[q] = 255 * a; d.data[q + 1] = 255 * clamp(0.5 + (f - 0.5) * 1.6, 0, 1); d.data[q + 3] = 255; }
  g.putImageData(d, 0, 0); return canvasTex(c);
}

export function buildFx() {
  X.tPuff.value = puffs(); X.tLeaf.value = TEX.leaves; const r = Math.random;
  // ---- дым из-под колёс и водяная пыль: aP — место и время рождения, aV — скорость и срок, aS — размер, случайность, плотность, вид ----
  const smoke = pool(Math.round(Q.smoke * 2.5), [['aP', 4], ['aV', 4], ['aS', 4]], mat({
    vertexShader: `
      ${LIGHT} attribute vec4 aP, aV, aS; varying vec2 vQ; varying vec4 vC; varying float vZ, vK;
      void main() {
        float t = uTime - aP.w, k = t / aV.w; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); if (k < 0.0 || k >= 1.0) return;
        vec3 p = aP.xyz + aV.xyz * (1.0 - exp(-1.9 * t)) / 1.9; float s = aS.x * (0.3 + 1.35 * sqrt(k)); p.y += (aS.w > 0.5 ? 0.1 * t - 0.35 * t * t : 0.32 * t + 0.1 * t * t) + s * 0.35;
        p.xz += vec2(sin(p.y * 1.3 + aS.y * 9.0 + t * 1.7), cos(p.y * 1.1 + aS.y * 17.0 + t * 1.4)) * 0.16 * t; vec4 mv = viewMatrix * vec4(p, 1.0); float a = aS.y * 6.283 + t * (aS.y - 0.5) * 1.5, c = cos(a), n = sin(a);
        mv.xy += mat2(c, n, -n, c) * position.xy * s; vZ = -mv.z; vK = k; vQ = (position.xy * 0.5 + 0.5 + vec2(floor(fract(aS.y * 7.0) * 2.0), floor(fract(aS.y * 13.0) * 2.0))) * 0.5;
        // у самой камеры дым тает, чтобы не закрывать дорогу
        vC = vec4(airLight(p, 1.6) * 0.86, aS.z * smoothstep(0.0, 0.07, k) * pow(1.0 - k, 1.5) * smoothstep(1.6, 6.5, vZ)); gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      ${VIEW_GLSL} varying vec2 vQ; varying vec4 vC; varying float vZ, vK; uniform sampler2D tPuff; uniform vec2 uPx;
      void main() {
        // карта глубины вдвое мельче кадра и у края кузова показывает машину там, где уже виден фон. Этот пиксель проверку глубины прошёл,
        // значит, перед дымом ничего нет: берём самого дальнего соседа, иначе по краю машины идут тёмные зубчики
        vec2 q = texture2D(tPuff, vQ).rg, u = gl_FragCoord.xy * uPx, o = uPx * 2.0; float d = viewZ(u); if (d < vZ) d = max(max(viewZ(u + vec2(o.x, 0.0)), viewZ(u - vec2(o.x, 0.0))), max(viewZ(u + vec2(0.0, o.y)), viewZ(u - vec2(0.0, o.y))));
        float soft = clamp((d - vZ) / 0.55, 0.0, 1.0), a = vC.a * smoothstep(vK * 0.35, 1.0, q.r) * soft; if (a < 0.003) discard; gl_FragColor = vec4(vC.rgb * (0.72 + 0.5 * q.g), a); }`,
  }), 5); smoke.limit(Q.smoke);

  // ---- искры и выхлоп ----
  const sparks = pool(160, [['aP', 4], ['aV', 4]], mat({
    blending: THREE.AdditiveBlending, vertexShader: `
      attribute vec4 aP, aV; uniform float uTime; varying vec3 vC; varying vec2 vQ;
      void main() { float t = uTime - aP.w, k = t / aV.w; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); if (k < 0.0 || k >= 1.0) return; vec3 g = vec3(0.0, -9.8, 0.0), p = aP.xyz + aV.xyz * t + g * t * t * 0.5, v = aV.xyz + g * t; if (p.y < 0.03) { p.y = 0.03 + abs(p.y) * 0.25; v.y = -v.y * 0.3; }
        vec4 a = viewMatrix * vec4(p - v * 0.022, 1.0), b = viewMatrix * vec4(p, 1.0), m = mix(a, b, position.y * 0.5 + 0.5); vec3 s = normalize(cross(b.xyz - a.xyz + vec3(1e-4), m.xyz)); m.xyz += s * position.x * max(0.006, -m.z * 0.0011); vQ = position.xy; vC = mix(vec3(9.0, 5.2, 1.9), vec3(5.0, 0.9, 0.12), k) * (1.0 - k); gl_Position = projectionMatrix * m; }`,
    fragmentShader: 'varying vec3 vC; varying vec2 vQ; void main() { gl_FragColor = vec4(vC * (1.0 - vQ.x * vQ.x) * (0.5 + 0.5 * vQ.y), 1.0); }',
  }), 6);
  const flames = pool(12, [['aP', 4], ['aV', 4]], mat({
    blending: THREE.AdditiveBlending, vertexShader: `
      attribute vec4 aP, aV; uniform float uTime; varying float vK; varying vec2 vQ;
      void main() { float t = uTime - aP.w; vK = t / aV.w; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); if (vK < 0.0 || vK >= 1.0) return; vec4 a = viewMatrix * vec4(aP.xyz, 1.0), b = viewMatrix * vec4(aP.xyz + aV.xyz * (0.35 + 0.65 * vK), 1.0), m = mix(a, b, position.y * 0.5 + 0.5); vec3 s = normalize(cross(b.xyz - a.xyz + vec3(1e-4), m.xyz)); m.xyz += s * position.x * 0.085; vQ = position.xy; gl_Position = projectionMatrix * m; }`,
    fragmentShader: 'varying float vK; varying vec2 vQ; void main() { float y = vQ.y * 0.5 + 0.5, w = sin(y * 3.1) * (1.1 - 0.6 * y), a = smoothstep(w, w * 0.2, abs(vQ.x)) * (1.0 - vK); gl_FragColor = vec4(mix(vec3(1.4, 2.6, 9.0), vec3(12.0, 5.0, 1.2), smoothstep(0.05, 0.45, y)) * a, 1.0); }',
  }), 6);

  // ---- следы шин: лента четырёхугольников, старые исчезают первыми ----
  const MAX = 3600, sg = new THREE.BufferGeometry(), sp = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3), sa = new THREE.BufferAttribute(new Float32Array(MAX * 8), 2), idx = []; for (let i = 0; i < MAX; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  sp.setUsage(THREE.DynamicDrawUsage); sa.setUsage(THREE.DynamicDrawUsage); sg.setAttribute('position', sp); sg.setAttribute('aS', sa); sg.setIndex(idx);
  add(sg, mat({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { tNoise: U.tNoise }, vertexShader: 'attribute vec2 aS; varying vec2 vS; varying vec3 vP; varying float vZ; void main() { vS = aS; vP = position; vec4 m = viewMatrix * vec4(position, 1.0); vZ = -m.z; gl_Position = projectionMatrix * m; }',
    fragmentShader: 'varying vec2 vS; varying vec3 vP; varying float vZ; uniform sampler2D tNoise; uniform float uFogD; void main() { float n = texture2D(tNoise, vP.xz * 1.3).g, e = smoothstep(1.0, 0.72, abs(vS.x)) * (0.75 + 0.25 * smoothstep(0.1, 0.25, abs(abs(vS.x) - 0.38))); gl_FragColor = vec4(vec3(0.006), vS.y * e * (0.55 + 0.6 * n) * exp(-uFogD * uFogD * vZ * vZ)); }' }), -3);
  const last = []; let si = 0;
  const skid = (w, x, y, z, nx, nz, half, a) => {
    const l = last[w]; if (a < 0.02) { last[w] = null; return; } if (l && Math.hypot(x - l.x, z - l.z) < 0.16) return; const e = { x, z, a, p: [x + nx * half, y + 0.006, z + nz * half, x - nx * half, y + 0.006, z - nz * half] };
    if (l && Math.hypot(x - l.x, z - l.z) < 1.6) { sp.array.set([...l.p, e.p[3], e.p[4], e.p[5], e.p[0], e.p[1], e.p[2]], si * 12); sa.array.set([1, l.a, -1, l.a, -1, a, 1, a], si * 8); sp.addUpdateRange(si * 12, 12); sa.addUpdateRange(si * 8, 8); sp.needsUpdate = sa.needsUpdate = true; si = (si + 1) % MAX; } last[w] = e;
  };

  // ---- пыль: частицы живут в коробке вокруг камеры и видны там, где до них достаёт свет ----
  const box = 'vec3 wrap(vec3 p, vec3 b) { return mod(p - uCam + b * 0.5, b) - b * 0.5 + uCam; }';
  const motes = add(quads(1100, [['aS', 4, r]]), mat({
    blending: THREE.AdditiveBlending, vertexShader: `${LIGHT} attribute vec4 aS; varying vec2 vQ; varying vec3 vC; ${box}
      void main() { vec3 p = wrap(aS.xyz * vec3(26.0, 9.0, 26.0) + vec3(uTime * 0.35, sin(uTime * 0.3 + aS.w * 20.0) * 0.5, uTime * 0.16 + cos(uTime * 0.23 + aS.w * 31.0) * 0.6), vec3(26.0, 9.0, 26.0)); vec4 m = viewMatrix * vec4(p, 1.0); float z = -m.z; m.xy += position.xy * max(0.0045 + 0.006 * aS.w * aS.w, z * 0.0007); vQ = position.xy; vC = airLight(p, 3.0) * (0.1 + 0.16 * aS.w) * smoothstep(0.5, 1.6, z) * (1.0 - smoothstep(7.0, 13.0, z)) * step(0.05, p.y); gl_Position = projectionMatrix * m; }`,
    fragmentShader: 'varying vec2 vQ; varying vec3 vC; void main() { gl_FragColor = vec4(vC * smoothstep(1.0, 0.1, dot(vQ, vQ)), 1.0); }',
  }), 4);
  const leaves = add(quads(70, [['aS', 4, r]]), mat({
    transparent: false, depthWrite: true, vertexShader: `${LIGHT} attribute vec4 aS; varying vec2 vQ; varying vec3 vC; ${box}
      void main() { float w = aS.w * 6.283, t = uTime * (0.7 + 0.5 * aS.y); vec3 b = vec3(44.0, 11.0, 44.0), p = wrap(aS.xyz * b + vec3(uTime * 0.9 + sin(t * 1.3 + w) * 0.9, -uTime * (0.55 + 0.35 * aS.x), uTime * 0.4 + cos(t + w) * 0.9), b); vec3 a = normalize(vec3(sin(t * 2.1 + w), cos(t * 1.3), sin(t * 1.7))), c = normalize(cross(a, vec3(0.3, 1.0, 0.2))); vec3 q = p + (a * position.x + c * position.y) * 0.05; vQ = position.xy; vC = airLight(p, 1.0) * mix(vec3(0.75, 0.42, 0.1), vec3(0.6, 0.18, 0.05), aS.z) * 1.3; gl_Position = p.y < 0.05 || p.y > 9.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(q, 1.0); }`,
    fragmentShader: 'varying vec2 vQ; varying vec3 vC; void main() { float w = 0.62 * (1.0 - vQ.y * vQ.y) * (1.0 + 0.25 * sin(vQ.y * 18.0)); if (abs(vQ.x) > w) discard; gl_FragColor = vec4(vC * (0.8 + 0.35 * step(0.06, abs(vQ.x))), 5.0); }',
  }));

  // ---- дождь: полоски вдоль скорости и всплески на дороге ----
  const drops = add(quads(Q.drops, [['aS', 4, r]]), mat({
    blending: THREE.AdditiveBlending, uniforms: { uCamV: X.uCamV }, vertexShader: `${LIGHT} uniform vec3 uCamV; attribute vec4 aS; varying vec2 vQ; varying vec3 vC; ${box}
      void main() { vec3 v = vec3(1.7, -14.0 * (0.8 + 0.4 * aS.w), 0.8), p = wrap(aS.xyz * vec3(36.0, 22.0, 36.0) + v * uTime, vec3(36.0, 22.0, 36.0)); vec4 a = viewMatrix * vec4(p - (v - uCamV) * 0.034, 1.0), b = viewMatrix * vec4(p, 1.0), m = mix(a, b, position.y * 0.5 + 0.5); vec3 s = normalize(cross(b.xyz - a.xyz + vec3(1e-4), m.xyz)); float z = -m.z; m.xyz += s * position.x * max(0.0035, 0.0009 * z); vQ = position.xy;
        vC = airLight(p, 1.2) * (0.12 + 0.3 * aS.y) * smoothstep(0.5, 1.8, z) * (1.0 - smoothstep(9.0, 20.0, z)); gl_Position = projectionMatrix * m; }`,
    fragmentShader: 'varying vec2 vQ; varying vec3 vC; void main() { gl_FragColor = vec4(vC * (1.0 - vQ.x * vQ.x) * smoothstep(-1.0, 0.0, vQ.y), 1.0); }',
  }), 7);
  // всплеск: у половины капель — кольцо, лежащее на воде, у другой половины — четыре брызги, летящие по дуге
  const splash = add(quads(Q.drops >> 3, [['aS', 4, r]]), mat({
    blending: THREE.AdditiveBlending, vertexShader: `${LIGHT} attribute vec4 aS; varying vec2 vQ; varying vec3 vC; varying float vF, vR, vN;
      void main() { float k = uTime / (0.26 + 0.2 * aS.z) + aS.w * 7.0, n = floor(k), f = fract(k); vec2 h = fract(sin(vec2(n * 12.9898 + aS.x * 78.233, n * 39.346 + aS.y * 11.135)) * 43758.5453); vec3 p = vec3(uCam.x + (h.x - 0.5) * 26.0, 0.015, uCam.z + (h.y - 0.5) * 26.0); vR = step(0.5, aS.y); vF = f; vN = h.x * 91.0; vQ = position.xy; float z = -(viewMatrix * vec4(p, 1.0)).z;
        vC = airLight(p, 1.0) * (1.0 - f) * (0.5 + 0.5 * aS.x) * smoothstep(0.6, 1.8, z) * (1.0 - smoothstep(7.0, 13.0, z)); vec4 m; if (vR > 0.5) m = viewMatrix * vec4(p + vec3(position.x, 0.0, position.y) * (0.015 + 0.055 * sqrt(f)), 1.0); else { m = viewMatrix * vec4(p, 1.0); m.xy += vec2(position.x, position.y + 0.9) * 0.05; } gl_Position = projectionMatrix * m; }`,
    fragmentShader: `varying vec2 vQ; varying vec3 vC; varying float vF, vR, vN;
      void main() { float a = 0.0; if (vR > 0.5) { float d = length(vQ); a = smoothstep(0.62, 0.84, d) * smoothstep(1.0, 0.88, d) * 0.3; } else for (int i = 0; i < 4; i++) { vec2 q = fract(vec2(vN, vN * 1.7) + float(i) * vec2(0.37, 0.61)); vec2 c = vec2((q.x * 2.0 - 1.0) * 0.95 * vF, -0.85 + (1.6 + 1.5 * q.y) * vF - 2.6 * vF * vF); a += smoothstep(0.06 + 0.1 * q.y, 0.02, length(vQ - c)) * 0.5; } if (a < 0.01) discard; gl_FragColor = vec4(vC * a, 1.0); }`,
  }), 7);

  const pc = V3(), cv = V3(), t = () => U.uTime.value, col = (o, l, k = 1) => o.set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity * k);
  return {
    breakSkids(slot = 0) { last.fill(null, slot * 4, slot * 4 + 4); }, crowd(n) { smoke.limit(Math.round(Q.smoke * (1 + n / 2))); }, camV: X.uCamV.value, dust: true,      // camV — скорость камеры: вдоль неё вытягиваются капли; dust — видны ли пылинки
    // След, дым и водяная пыль зависят от скорости скольжения каждого колеса, а не от «режима заноса». c — состояние машины, dir — куда смотрит нос,
    // puff — накопленный дым по колёсам, slot — номер машины: следы у каждой свои, k — доля дыма: чужой машине вдали хватает меньшей
    tyres(dt, c, dir, puff, width, slot = 0, k = 1) {
      const v = c.body.velocity, w0 = c.body.angularVelocity.y, wet = now.wet, dry = 1 - sstep(0.55, 1, wet) * 0.75, half = 0.12 * width / 275, j = () => r() - 0.5, thin = slot ? 1 + wet * 1.2 : 1;      // чужую машину видно сбоку: в дождь клубы чаще, но прозрачнее, иначе дым распался бы на бусины
      c.wheels.forEach((w, i) => {
        const vx = v.x + w0 * w.rz, vz = v.z - w0 * w.rx, l = Math.hypot(vx, vz) || 1, hot = w.on ? sstep(2.6, 10, w.slip) : 0; skid(slot * 4 + i, w.x, w.y, w.z, -vz / l, vx / l, half, hot * (w.off > 0.1 ? 0.3 : 0.85) * (1 - 0.6 * wet));
        puff[i] += dt * k * (hot * 30 * dry * thin * c.T.smoke[i >> 1] + (w.on ? wet * wet * sstep(5, 24, c.speed + w.slip * 0.5) * 26 : 0));
        while (puff[i] > 1) {
          puff[i]--; const spray = r() > hot * 30 * dry * thin / (hot * 30 * dry * thin + wet * wet * 26 * sstep(5, 24, c.speed + w.slip * 0.5) + 1e-6), sx = dir.x * (w.vx - w.w * WHEEL_R), sz = dir.z * (w.vx - w.w * WHEEL_R);
          if (spray) this.smoke(w.x + j() * 0.2, w.y + 0.1, w.z + j() * 0.2, vx * 0.45 + sx * 0.12 + j() * 1.6, 0.8 + r() * 1.1, vz * 0.45 + sz * 0.12 + j() * 1.6, 0.4 + r() * 0.35, 0.5 + r() * 0.4, 0.13 * wet, 1);
          else this.smoke(w.x + j() * 0.25, w.y + 0.1, w.z + j() * 0.25, vx * 0.22 + sx * 0.1 + j() * 0.9, 0.25 + r() * 0.5, vz * 0.22 + sz * 0.1 + j() * 0.9, 1.3 + r() * 1.3, 0.62 + r() * 0.55, (0.2 + 0.26 * hot) * (i < 2 ? 0.5 : 1) / thin ** 0.7);
        }
      });
    },
    // kind 0 — дым шин, 1 — водяная пыль
    smoke(x, y, z, vx, vy, vz, life, size, dens, kind = 0) { smoke.emit([x, y, z, t()], [vx, vy, vz, life], [size, r(), dens, kind]); },
    spark(p, n, k, v) { for (let i = 0; i < k; i++) sparks.emit([p.x, p.y, p.z, t()], [n.x * v * r() + (r() - 0.5) * v, r() * v * 0.7, n.z * v * r() + (r() - 0.5) * v, 0.25 + r() * 0.45]); },
    flame(p, d, l) { flames.emit([p.x, p.y, p.z, t()], [d.x * l, d.y * l + 0.04, d.z * l, 0.07 + r() * 0.05]); },
    update(dt) {
      camera.getWorldPosition(pc); if (dt > 0) { cv.subVectors(pc, X.uCam.value).divideScalar(dt); if (cv.lengthSq() < 6400) X.uCamV.value.lerp(cv, 1 - Math.exp(-10 * dt)); } X.uCam.value.copy(pc);
      col(X.uSunC.value, sun); X.uLampC.value.set(now.lampC.r, now.lampC.g, now.lampC.b).multiplyScalar(now.lamp); X.hP.value.copy(head.position); X.hD.value.subVectors(head.target.position, head.position).normalize(); col(X.hC.value, head); X.tP.value.copy(tail.position); col(X.tC.value, tail); X.uFogD.value = now.den;
      drops.visible = splash.visible = now.rain; motes.visible = !now.rain && this.dust; leaves.visible = !now.rain;
    },
  };
}
