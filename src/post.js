// post.js — кадр: глубина и нормали → SSAO → отражение улицы для машины → зеркало асфальта → сам кадр →
// объёмный свет. Дальше обычная цепочка EffectComposer: bloom → ACES → сглаживание → виньетка и зерно
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { V3, clamp } from './util.js';
import { renderer, scene, camera, Q, store, sortCrowd, setPass } from './core.js';
import { U, FAR_GLSL, SWAY_GLSL } from './materials.js';
import { TEX } from './textures.js';
import { floors } from './city.js';
import { sun, head, now, studio, nearLamps, castShadows, turn } from './light.js';
import { mirrors, drawMirror, showMirrors } from './mirrors.js';

const FS_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export const VIEW_GLSL = `
  uniform highp sampler2D tDepth; uniform vec2 uTan, uNF; uniform float uJit;
  float viewZ(vec2 uv) { return uNF.x * uNF.y / (uNF.y - textureLod(tDepth, uv, 0.0).x * (uNF.y - uNF.x)); }
  vec3 viewPos(vec2 uv) { float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }
  float ign(vec2 p) { p += uJit * 5.588238; return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;
export const VU = { tDepth: { value: null }, uTan: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() }, uJit: { value: 0 } };
const fsMat = (uniforms, fragmentShader, defines = {}) => new THREE.ShaderMaterial({ uniforms: { ...VU, ...uniforms }, vertexShader: FS_VERT, fragmentShader: 'varying vec2 vUv;' + VIEW_GLSL + fragmentShader, defines, depthTest: false, depthWrite: false });
export const carView = { obj: null, on: true };              // машина: из её точки снимаем кубическую карту отражений

// Фоторежим: пробы складываются в отдельный буфер ещё до bloom и ACES, поэтому размытые огни остаются яркими. n — сколько уже сложено,
// dof — [размер кружка, расстояние до резкости, стороны кадра], jit — сдвиг шума, чтобы он усреднялся
// mute — проба копится молча, экран не трогаем
export const shot = { on: false, mute: false, n: 0, jit: 0, dof: V3(), free() { sp.acc?.dispose(); sp.acc = null; } };

class ScenePass extends Pass {
  constructor() {
    super();
    const rt = o => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, ...o }), HF = THREE.HalfFloatType;
    this.pre = rt({ depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.pre.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.aoA = rt(); this.aoB = rt(); this.volA = rt({ type: HF }); this.volB = rt({ type: HF });
    this.main = rt({ type: HF, depthBuffer: true, samples: Q.msaa });
    this.refl = rt({ type: HF, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cube = new THREE.WebGLCubeRenderTarget(160, { type: HF, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.cc = new THREE.CubeCamera(0.4, 420, this.cube); this.cc.coordinateSystem = renderer.coordinateSystem; this.cc.updateCoordinateSystem(); this.face = 0; this.warm = 6; this.fresh = true;
    this.cc.children.forEach(c => { c.layers.set(0); c.layers.enable(1); c.layers.enable(3); });
    this.vcam = new THREE.PerspectiveCamera(); for (const l of [1, 3, 7]) this.vcam.layers.enable(l);
    this.nrm = [0, 1, 2].map(() => new THREE.MeshNormalMaterial()); this.solids = null; this.leaf = new THREE.ShaderMaterial({ uniforms: { map: { value: TEX.leaves }, uTime: U.uTime }, side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; varying vec3 vN; uniform float uTime; void main() { vUv = uv; vec3 p = position; mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        ${SWAY_GLSL('p', 'm[3]')} vN = normalize(mat3(viewMatrix) * mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * m * vec4(p, 1.0); }`,
      fragmentShader: 'varying vec2 vUv; varying vec3 vN; uniform sampler2D map; void main() { if (texture2D(map, vUv).a < 0.42) discard; gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0); }' });
    this.quad = new FullScreenQuad(); VU.tDepth.value = this.pre.depthTexture;

    // SSAO: точки по спирали вокруг пикселя; чем больше соседей торчит над поверхностью, тем темнее угол
    this.ao = fsMat({ tN: { value: this.pre.texture }, uR: { value: 0.8 }, uI: { value: 1.2 } }, `
      uniform sampler2D tN; uniform float uR, uI;
      void main() {
        vec3 P = viewPos(vUv); if (-P.z > 90.0) { gl_FragColor = vec4(1.0); return; }
        float R = uR * (1.0 + 0.02 * -P.z); vec3 N = normalize(texture2D(tN, vUv).xyz * 2.0 - 1.0); float sc = min(R * 0.5 / (uTan.y * -P.z), 0.22), ph = ign(gl_FragCoord.xy) * 6.2832, s = 0.0;
        for (int i = 0; i < AO_N; i++) {
          float a = (float(i) + 0.5) / float(AO_N), g = a * 43.98 + ph; vec3 v = viewPos(vUv + vec2(cos(g) * uTan.y / uTan.x, sin(g)) * sc * a) - P;
          float vv = dot(v, v), f = max(R * R - vv, 0.0); s += f * f * f * max((dot(v, N) - 0.014 - 0.0025 * -P.z) / (0.01 + vv), 0.0);
        }
        float A = max(0.0, 1.0 - s * uI * 5.0 / (pow(R, 6.0) * float(AO_N)));
        gl_FragColor = vec4(vec3(mix(A, 1.0, smoothstep(45.0, 90.0, -P.z))), 1.0);
      }`, { AO_N: Q.ao });
    // размытие, которое не перетекает через края предметов
    this.blur = fsMat({ tA: { value: null }, uDir: { value: new THREE.Vector2() } }, `
      uniform sampler2D tA; uniform vec2 uDir;
      void main() { float z = viewZ(vUv); vec4 s = texture2D(tA, vUv) * 0.2; float w = 0.2;
        for (int i = 1; i < 5; i++) { float g = 0.2 * exp(-float(i * i) * 0.11); for (int k = -1; k < 2; k += 2) { vec2 q = vUv + uDir * float(i * k); float h = g * max(0.0, 1.0 - abs(viewZ(q) - z) * 5.0 / (0.25 + z * 0.12)); s += texture2D(tA, q) * h; w += h; } }
        gl_FragColor = s / w; }`);
    // объёмный свет: идём по лучу зрения и в каждой точке спрашиваем у карт теней, долетает ли сюда солнце
    const v3 = () => ({ value: V3() });
    this.vol = fsMat({ uCamW: { value: camera.matrixWorld }, uTime: U.uTime, tNoise: U.tNoise, tSunD: U.tSunD, mSun: { value: sun.shadow.matrix }, uSunW: U.uSunW, uSunC: v3(), uLampC: v3(), uDen: { value: 0.01 }, lP: { value: nearLamps }, hP: v3(), hD: v3(), hC: v3(), tFar: U.tFar, uFarM: U.uFarM, uFarS: U.uFarS }, `
      ${FAR_GLSL}
      uniform mat4 uCamW, mSun; uniform sampler2D tNoise; uniform highp sampler2DShadow tSunD; uniform float uTime, uDen; uniform vec3 uSunW, uSunC, uLampC, lP[6], hP, hD, hC;
      float sunAt(vec3 p) { vec3 c = (mSun * vec4(p, 1.0)).xyz; vec2 e = abs(c.xy * 2.0 - 1.0); return farAt(p) * (max(e.x, e.y) > 0.98 ? 1.0 : texture(tSunD, c - vec3(0.0, 0.0, 0.0012))); }
      float hg(float c, float g) { float k = 1.0 + g * g - 2.0 * g * c; return (1.0 - g * g) / (12.566 * k * sqrt(k)); }
      void main() {
        vec3 vp = viewPos(vUv), ro = uCamW[3].xyz, rd = normalize(mat3(uCamW) * vp), L = vec3(0.0); float len = min(length(vp), 130.0), T = 1.0, pr = 0.0, jt = ign(gl_FragCoord.xy), pS = hg(dot(uSunW, rd), 0.7) * 0.75 + 0.02, pH = hg(dot(hD, -rd), 0.35);
        for (int j = 0; j < VOL_N; j++) {
          float e = (float(j) + 1.0) / float(VOL_N); e = len * e * sqrt(e); float ds = e - pr, t = pr + ds * jt; pr = e; vec3 p = ro + rd * t;
          float dn = uDen * exp(-max(p.y, 0.0) * 0.028) * (0.45 + 1.1 * textureLod(tNoise, p.xz * 0.021 + vec2(uTime * 0.004, p.y * 0.03 - uTime * 0.003), 1.0).r);
          vec3 S = uSunC * pS * sunAt(p), q; float nr = 0.085 * smoothstep(0.5, 10.0, t);      // под самым фонарём свет не должен белить весь кадр: ближние метры почти не светятся, конус виден со стороны
          for (int i = 0; i < 6; i++) { q = p - lP[i]; float d2 = dot(q, q) + 0.6; S += uLampC * smoothstep(0.2, 0.8, -q.y * inversesqrt(d2)) / d2 * nr; }
          q = p - hP; float d2 = dot(q, q), c = dot(q, hD) * inversesqrt(d2); S += hC * smoothstep(0.86, 0.985, c) / (d2 + 3.0) * pH;
          T *= exp(-dn * ds); L += S * dn * T * ds;
        }
        gl_FragColor = vec4(L, 1.0);
      }`, { VOL_N: Q.vol });
    // объёмный свет посчитан в 2–4 раза мельче: из четырёх соседних точек берём те, что на той же глубине, что и пиксель
    const mixU = { tC: { value: this.main.texture }, tV: { value: this.volA.texture }, uV: { value: new THREE.Vector2() }, uDof: { value: shot.dof } }, mixF = `
      uniform sampler2D tC, tV; uniform vec2 uV; uniform vec3 uDof;
      void main() {
        vec4 c = texture2D(tC, vUv);
        #ifdef PHOTO
          // проб конечное число, и вместо ровного кружка размытия видны точки: заполняем промежутки, но резкое в размытое не тащим
          if (uDof.x > 0.0) { float R = uDof.x * abs(1.0 / uDof.y - 1.0 / max(c.a, 0.2)), ph = ign(gl_FragCoord.xy) * 6.283, w = 1.0; vec3 s = min(c.rgb, vec3(60.0)); if (R > 0.0004) { for (int i = 0; i < 8; i++) { float a = ph + float(i) * 2.4, q = sqrt((float(i) + 0.5) / 8.0) * R; vec4 t = textureLod(tC, vUv + vec2(cos(a) / uDof.z, sin(a)) * q, 0.0); float k = step(q, 1.6 * uDof.x * abs(1.0 / uDof.y - 1.0 / max(t.a, 0.2))); s += min(t.rgb, vec3(60.0)) * k; w += k; } c.rgb = s / w; } }
        #endif
        vec2 p = vUv * uV - 0.5, f = fract(p); vec3 s = vec3(0.0); float w = 0.0, z = min(c.a, 130.0);
        for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i & 1), float(i >> 1)), q = (floor(p) + o + 0.5) / uV, b = mix(1.0 - f, f, o); float k = (b.x * b.y + 0.02) / (0.03 + abs(min(viewZ(q), 130.0) - z) / (0.3 + z * 0.08)); s += texture2D(tV, q).rgb * k; w += k; }
        gl_FragColor = vec4(min(max(c.rgb, 0.0), vec3(60.0)) + s / w, 1.0);
      }`;
    this.mix = fsMat(mixU, mixF); this.add = Object.assign(fsMat(mixU, mixF, { PHOTO: 1 }), { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor });
    this.copy = fsMat({ tA: { value: null } }, 'uniform sampler2D tA; void main() { gl_FragColor = texture2D(tA, vUv); }');
  }
  dispose() { this.acc?.dispose(); for (const k of ['pre', 'aoA', 'aoB', 'volA', 'volB', 'main', 'refl', 'cube']) this[k].dispose(); for (const k of ['ao', 'blur', 'vol', 'mix', 'add', 'copy', 'leaf']) this[k].dispose(); this.nrm.forEach(m => m.dispose()); }
  setSize(w, h) {
    const s = (t, k) => t.setSize(Math.max(2, Math.ceil(w * k)), Math.max(2, Math.ceil(h * k)));
    s(this.pre, 0.5); s(this.aoA, 0.5); s(this.aoB, 0.5); s(this.main, 1); s(this.refl, Q.refl); s(this.volA, 1 / Q.volDiv); s(this.volB, 1 / Q.volDiv); this.mix.uniforms.uV.value.set(this.volA.width, this.volA.height); U.uPx.value.set(1 / w, 1 / h);
  }
  draw(r, mat, target) { this.quad.material = mat; r.setRenderTarget(target); this.quad.render(r); }
  smooth(r, a, b, k) { const m = this.blur.uniforms; m.tA.value = a.texture; m.uDir.value.set(k / a.width, 0); this.draw(r, this.blur, b); m.tA.value = b.texture; m.uDir.value.set(0, k / a.height); this.draw(r, this.blur, a); }
  render(r, write) {
    const ty = Math.tan(camera.fov * Math.PI / 360), mask = camera.layers.mask; VU.uTan.value.set(ty * camera.aspect, ty); VU.uNF.value.set(camera.near, camera.far); camera.updateMatrixWorld(); sortCrowd(camera); castShadows(); setPass(); VU.uJit.value = shot.jit;
    U.uAo.value = 0; U.uReflOn.value = 0; if (!this.solids) { this.solids = []; scene.traverse(o => { if (o.isMesh && o.layers.mask & 1) { let s = null; if (!o.isInstancedMesh && !o.matrixAutoUpdate && o.parent === scene) { o.geometry.boundingSphere || o.geometry.computeBoundingSphere(); s = o.geometry.boundingSphere; } this.solids.push({ o, s, m: null, n: this.nrm[o.isInstancedMesh ? o.instanceColor ? 2 : 1 : 0] }); } }); }
    // Глубину и нормали читают только тени в углах (до 90 м) и объёмный свет (до 130 м), поэтому всё, что дальше, в этот проход не попадает
    const at = camera.matrixWorld.elements, cut = this.cut ||= []; cut.length = 0; setPass(135, 135); for (const { o, s } of this.solids) if (s && o.visible && Math.hypot(s.center.x - at[12], s.center.y - at[13], s.center.z - at[14]) - s.radius > 135) { o.visible = false; cut.push(o); }
    // обычным предметам, копиям и крашеным копиям нужны разные программы. С одним материалом на всех three выбирал бы их заново на каждой смене
    for (const q of this.solids) { q.m = q.o.material; q.o.material = q.n; } camera.layers.set(0); const env = scene.environment; scene.environment = null; r.setClearColor(0x8080ff, 1); r.setRenderTarget(this.pre); r.render(scene, camera); for (const q of this.solids) q.o.material = q.m; camera.layers.set(3); scene.overrideMaterial = this.leaf; r.autoClear = false; r.render(scene, camera); r.autoClear = true; scene.overrideMaterial = null; scene.environment = env; r.setClearColor(0x000000, 1); for (const o of cut) o.visible = true; setPass();
    this.draw(r, this.ao, this.aoA); this.smooth(r, this.aoA, this.aoB, 1); U.tAO.value = this.aoA.texture;

    // На задней передаче нечётные кадры отданы зеркалам заднего вида, а куб отражений и асфальт делят чётные
    const rear = mirrors.on && !shot.on;
    if (carView.obj && carView.on && ((rear ? turn === 2 : turn & 1) || this.warm > 1)) {      // одна грань куба раз в два кадра; низ виден плохо, поэтому обновляется реже остальных
      const o = carView.obj; this.cc.position.copy(o.position); this.cc.position.y += 0.75; this.cc.updateMatrixWorld(true); U.uCarOn.value = 0; o.visible = false; setPass(75, 60, true); const n = this.warm; this.warm = 1;
      for (let i = 0; i < n; i++) { const f = n > 1 ? i : [2, 0, 5, 1, 4, 2, 0, 5, 1, 4, 3][this.face]; r.setRenderTarget(this.cube, f); r.render(scene, this.cc.children[f]); this.face = (this.face + 1) % 11; }
      o.visible = true; U.tCar.value = this.cube.texture; U.uCarOn.value = 1;
    }
    if ((rear ? !turn : !(turn & 1)) || shot.on || this.fresh) {                // улица, увиденная из-под асфальта: камера отражена относительно y = 0. Рисуем через кадр, в очередь с гранью куба
      const v = this.vcam, f = camera.getWorldDirection(V3()), p = camera.getWorldPosition(V3());
      v.position.set(p.x, -p.y, p.z); v.up.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())); v.up.y *= -1; v.lookAt(p.x + f.x, -p.y - f.y, p.z + f.z); v.updateMatrixWorld(); v.projectionMatrix.copy(camera.projectionMatrix); for (const i of [0, 8, 5, 9]) v.projectionMatrix.elements[i] /= 1.06; v.projectionMatrixInverse.copy(v.projectionMatrix).invert(); this.fresh = false;      // запас по краям: за кадр камера успевает повернуться
      U.uReflM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
      floors.forEach(m => { m.visible = false; }); setPass(125, 90); r.setRenderTarget(this.refl); r.render(scene, v); floors.forEach(m => { m.visible = true; }); U.tRefl.value = this.refl.texture;
    }
    if (rear) { if (mirrors.all) { mirrors.all = false; for (let i = 0; i < 3; i++) drawMirror(i); } else if (turn & 1) { drawMirror(1); drawMirror(turn - 1); } }      // среднее обновляется каждый второй кадр, боковые по очереди
    U.uReflOn.value = 1; U.uAo.value = 1; setPass(); camera.layers.mask = mask; r.setRenderTarget(this.main); r.render(scene, camera);

    const u = this.vol.uniforms, col = (o, l) => o.set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
    col(u.uSunC.value, sun); u.uLampC.value.set(now.lampC.r, now.lampC.g, now.lampC.b).multiplyScalar(now.lamp); u.uDen.value = now.vol; col(u.hC.value, head); u.hP.value.copy(head.position); u.hD.value.subVectors(head.target.position, head.position).normalize();
    this.draw(r, this.vol, this.volA); this.smooth(r, this.volA, this.volB, 1);
    if (!shot.on) { this.draw(r, this.mix, this.renderToScreen ? null : write); return; }
    const { width, height } = this.main; this.acc ||= new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: r.extensions.has('EXT_float_blend') ? THREE.FloatType : THREE.HalfFloatType }); if (this.acc.width !== width || this.acc.height !== height) { this.acc.setSize(width, height); shot.n = 0; }
    this.add.blendAlpha = 1 / ++shot.n; r.autoClear = false; this.draw(r, this.add, this.acc); r.autoClear = true; this.copy.uniforms.tA.value = this.acc.texture; this.draw(r, this.copy, write);      // среднее: каждая новая проба входит с весом 1/n
  }
}
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAsp: { value: 1 }, uPx: { value: new THREE.Vector2() }, uSpeed: { value: 0 }, uHit: { value: 0 }, uCool: { value: new THREE.Vector3(0.93, 1, 1.06) }, uWarm: { value: new THREE.Vector3(1.05, 1, 0.94) }, uLook: { value: new THREE.Vector4(1.06, 1, 0, 0.42) }, uAA: { value: 1 } },
  vertexShader: FS_VERT,
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uTime, uAsp, uSpeed, uHit, uAA; uniform vec3 uCool, uWarm; uniform vec4 uLook; uniform vec2 uPx;
    void main() {
      vec2 d = vUv - vec2(0.5, 0.54); float r2 = dot(d, d); vec2 o = d * r2 * (0.006 + uHit * 0.03);          // лёгкая хроматическая аберрация у краёв
      // сглаживание (FXAA): ищем направление края по яркости четырёх соседей по диагонали и усредняем вдоль него
      const vec3 LUM = vec3(0.299, 0.587, 0.114); vec3 m = texture2D(tDiffuse, vUv).rgb, a = texture2D(tDiffuse, vUv - uPx).rgb, b = texture2D(tDiffuse, vUv + vec2(uPx.x, -uPx.y)).rgb, e = texture2D(tDiffuse, vUv + vec2(-uPx.x, uPx.y)).rgb, f = texture2D(tDiffuse, vUv + uPx).rgb;
      float la = dot(a, LUM), lb = dot(b, LUM), le = dot(e, LUM), lf = dot(f, LUM), lm = dot(m, LUM), lo = min(lm, min(min(la, lb), min(le, lf))), hi = max(lm, max(max(la, lb), max(le, lf))), edge = uAA * smoothstep(0.04, 0.12, hi - lo - hi * 0.06); vec3 c = m;
      if (edge > 0.0) { vec2 q = vec2(le + lf - la - lb, la + le - lb - lf); q = clamp(q / (min(abs(q.x), abs(q.y)) + max((la + lb + le + lf) * 0.03125, 0.0078)), -8.0, 8.0) * uPx; vec3 A = 0.5 * (texture2D(tDiffuse, vUv - q / 6.0).rgb + texture2D(tDiffuse, vUv + q / 6.0).rgb), B = A * 0.5 + 0.25 * (texture2D(tDiffuse, vUv - q * 0.5).rgb + texture2D(tDiffuse, vUv + q * 0.5).rgb); float l = dot(B, LUM); c = mix(m, l < lo || l > hi ? A : B, edge); }
      if (r2 > 0.03) { c.r += texture2D(tDiffuse, vUv - o).r - m.r; c.b += texture2D(tDiffuse, vUv + o).b - m.b; }
      c = max(c + clamp((m - (a + b + e + f) * 0.25) * 0.45, -0.05, 0.05) * (1.0 - edge * 0.7), 0.0);              // резкость там, где нет края: возвращает фактуру после растягивания
      if (uSpeed > 0.01) { vec3 s = c; vec2 b = d * smoothstep(0.05, 0.42, r2) * uSpeed * 0.03; for (int i = 1; i < 6; i++) s += texture2D(tDiffuse, vUv - b * float(i)).rgb; c = s / 6.0; }   // смаз по краям на скорости
      float l = dot(c, vec3(0.299, 0.587, 0.114)); c = mix(c, c * mix(uCool, uWarm, smoothstep(0.08, 0.65, l)), 0.85); c = mix(vec3(dot(c, LUM)), c, uLook.x); vec3 z = clamp(c, 0.0, 1.0); c = mix(c, z * z * (3.0 - 2.0 * z), (uLook.y - 1.0) * 2.0); c = c * (1.0 - uLook.z) + uLook.z * vec3(0.85, 0.95, 1.1);
      c *= 1.0 - uLook.w * smoothstep(0.32, 0.88, length(d * vec2(min(uAsp, 1.9) * 0.62, 1.0)));                   // виньетка
      float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; c += g * 0.032 * (1.0 - l * 0.7);   // плёночное зерно, заодно прячет полосы на небе
      gl_FragColor = vec4(c, 1.0);
    }`,
};
export let composer, bloom, grade; let sp;
export const dyn = { k: clamp(store.get('sharp', 0.85), 0.68, 1) };                                 // динамическое разрешение: меньше пикселей, когда кадр не успевает
export function buildPost() {
  if (composer) { composer.passes.forEach(p => p.dispose()); composer.dispose(); }      // сам композитор освобождает только свои два буфера, а у свечения их ещё одиннадцать
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  composer.addPass(sp = new ScenePass());
  composer.addPass(bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.55, 1.6));
  // у UnrealBloomPass гауссиана обрезана на одной сигме, и ореолы выходят квадратными: берём радиусы больше и настоящий колокол
  bloom.separableBlurMaterials.forEach((m, i) => { const n = [5, 7, 9, 12, 15][i], c = Array.from({ length: n }, (_, k) => Math.exp(-4.2 * (k / n) ** 2)), s = c.reduce((a, v, k) => a + v * (k ? 2 : 1), 0); m.defines.KERNEL_RADIUS = n; m.uniforms.gaussianCoefficients.value = c.map(v => v / s); m.needsUpdate = true; });
  composer.addPass(new OutputPass()); composer.addPass(grade = new ShaderPass(GradeShader));
  resize();
}
// Шейдеры собираем заранее и параллельно, пока видна полоса загрузки: иначе первые кадры замирают на секунды
export async function warmUp() { renderer.setRenderTarget(sp.main); await renderer.compileAsync(scene, camera); renderer.setRenderTarget(null); }
export function resize() {
  const w = innerWidth || 1280, h = innerHeight || 720, k = Math.min(devicePixelRatio || 1, Math.sqrt(Q.px / (w * h))) * (shot.on ? 1 : dyn.k); resizeTo(Math.round(w * k), Math.round(h * k));
}
export function resizeTo(W, H) {
  renderer.setSize(W, H, false); composer.setSize(W, H); grade.uniforms.uAsp.value = W / H; grade.uniforms.uPx.value.set(1 / W, 1 / H); camera.aspect = W / H; camera.updateProjectionMatrix();
}
// Расстояние до того, что видно в точке кадра: лежит в прозрачности главного буфера
export function depthAt(u, v) { const b = new Uint16Array(4), t = sp.main; renderer.readRenderTargetPixels(t, Math.min(t.width - 1, u * t.width | 0), Math.min(t.height - 1, v * t.height | 0), 1, 1, b); return THREE.DataUtils.fromHalfFloat(b[3]); }
export function drawFrame(dt) { grade.uniforms.uTime.value = U.uTime.value; bloom.strength = now.bloom * (1 - 0.5 * studio.k); if (shot.on && shot.mute) sp.render(renderer, composer.writeBuffer); else { composer.render(dt); showMirrors(); } }
export const recount = () => { if (sp) sp.solids = null; };                     // на сцене появились новые предметы: список для затенения в углах собрать заново
export const refreshCube = () => { if (sp) sp.warm = 6; };                      // время суток сменилось: отражения на кузове обновить сразу все
