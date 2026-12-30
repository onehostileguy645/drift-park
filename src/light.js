// light.js — небо, солнце, фонари, время суток и погода
import * as THREE from 'three';
import { V3, clamp, sstep, lerp, rng } from './util.js';
import { renderer, scene, Q, setPass } from './core.js';
import { mirrors } from './mirrors.js';
import { LAMPS, HALF } from './plan.js';
import { U, M } from './materials.js';
import { GI, relight } from './gi.js';
import { LENS } from './city.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
// sun — направление НА солнце; I — его сила; amb — усиление рассеянного света в тени; lit — доля горящих окон; wet — влажность асфальта; exp — экспозиция
export const TIMES = {
  evening: { name: 'Закат', sun: V3(-0.962, 0.259, 0.084), I: 14, c: C(1, 0.55, 0.25), top: C(0.12, 0.24, 0.52), side: C(0.6, 0.5, 0.5), k: 0.95, glow: 0.72, cover: [0.42, 0.74], fog: C(0.36, 0.33, 0.38), fogSun: C(1, 0.5, 0.22), den: 0.0024, vol: 0.0022, lamp: 130, lampC: C(1, 0.78, 0.52), lit: 0.34, win: 1.05, shop: 1.1, exp: 0.74, amb: 1.4, wet: 0.62, bloom: 0.24, hemi: 0.3, stars: 0, disk: 200, neon: 0.55 },
  night: { name: 'Ночь', sun: V3(0.42, 0.6, -0.5), I: 0.16, c: C(0.6, 0.76, 1), top: C(0.011, 0.018, 0.04), side: C(0.05, 0.046, 0.06), k: 1, glow: 0.02, cover: [0.42, 0.72], fog: C(0.036, 0.037, 0.05), fogSun: C(0.01, 0.012, 0.018), den: 0.0037, vol: 0.017, lamp: 300, lampC: C(1, 0.74, 0.46), lit: 0.4, win: 1.1, shop: 1.5, exp: 1.12, amb: 1.4, wet: 0.82, bloom: 0.42, hemi: 0.03, stars: 1, disk: 1.6, neon: 1 },
  day: { name: 'День', sun: V3(0.42, 0.62, -0.52), I: 9.5, c: C(1, 0.95, 0.86), top: C(0.06, 0.21, 0.72), side: C(0.4, 0.64, 1), k: 1.15, glow: 0.6, cover: [0.5, 0.84], fog: C(0.58, 0.72, 0.92), fogSun: C(0.4, 0.36, 0.28), den: 0.0014, vol: 0.0022, lamp: 0, lampC: C(1, 0.8, 0.55), lit: 0.05, win: 0.9, shop: 1.4, exp: 0.64, amb: 2.45, wet: 0.1, bloom: 0.2, hemi: 0.6, stars: 0, disk: 300, neon: 0.12 },
};
for (const t of Object.values(TIMES)) t.sun.normalize();
export const now = { ...TIMES.evening, rain: false, key: 'evening' };    // текущие значения: с учётом погоды

const NEAR = 72;                                             // полуразмер ближней карты теней, м
export const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.3);
export const sun = new THREE.DirectionalLight(0xffffff, 1);
export const head = new THREE.SpotLight(0xfff1dc, 0, 85, 0.62, 0.35, 1.7);
export const tail = new THREE.PointLight(0xff2a14, 0, 11, 2);
const POOL = [0, 1].map(() => new THREE.SpotLight(0xffffff, 0, 30, 1.12, 0.6, 2));

const SKY_FRAG = `
  varying vec3 vD; uniform vec3 uTop, uSide, uSunW, uSunC, uFog, uFogSun; uniform vec2 uCover; uniform float uTime, uK, uGlow, uDisk, uStars, uCl;
  float h(vec2 p) { uvec2 q = uvec2(ivec2(p) + 32768) * uvec2(1597334673u, 3812015801u); return float((q.x ^ q.y) * 1597334673u) * 2.3283064e-10; }   // целые числа: у дробного хеша соседние ячейки изредка расходились, и в облаках был виден угол
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
  float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n(p); p = mat2(1.62, 1.18, -1.18, 1.62) * p + 17.0; a *= 0.5; } return s; }
  void main() {
    vec3 d = normalize(vD); float y = max(d.y, 0.0), s = max(dot(d, uSunW), 0.0); vec3 c = mix(uSide, uTop, pow(y, 0.6)) * uK;
    c += uSunC * uGlow * (pow(s, 8.0) * 0.55 + pow(s, 80.0) * 1.3);
    if (uStars > 0.0) { vec2 g = d.xz / (1.0 + y) * 210.0, i = floor(g); float q = h(i); c += step(0.994, q) * (1.0 - smoothstep(0.05, 0.4, length(fract(g) - 0.5))) * (0.3 + 0.7 * h(i + 7.0)) * uStars * smoothstep(0.05, 0.4, y) * 0.5; }
    vec2 q = d.xz / (y + 0.14) * 1.15 + uTime * 0.0035; float a = fb(q), cv = smoothstep(uCover.x, uCover.y, a), th = clamp(0.5 + (a - fb(q + normalize(uSunW.xz) * 0.22)) * 3.4, 0.0, 1.0);   // облако светлее с той стороны, где солнце
    vec3 cl = mix(mix(uSide, uTop, 0.35) * uK * 0.62, uSide * uK * 1.05 + uSunC * uCl, th) + uSunC * pow(s, 24.0) * uGlow * 1.6 * (1.0 - cv);
    c = mix(c, cl, cv * smoothstep(0.02, 0.22, y) * 0.92); c += uSunC * uDisk * smoothstep(0.99972, 0.99993, s) * (1.0 - cv * 0.96);
    c = mix(c, uSide * uK * 0.3, 1.0 - smoothstep(-0.1, 0.0, d.y)); c = mix(c, uFog + uFogSun * pow(s, 5.0), (1.0 - smoothstep(0.0, 0.13, abs(d.y - 0.01))) * 0.85);
    gl_FragColor = vec4(c, 900.0);
  }`;
const skyU = { uTop: { value: C() }, uSide: { value: C() }, uSunW: U.uSunW, uSunC: { value: C() }, uFog: { value: C() }, uFogSun: U.uFogSun, uCover: { value: new THREE.Vector2() }, uTime: U.uTime, uK: { value: 1 }, uGlow: { value: 1 }, uDisk: { value: 0 }, uStars: { value: 0 }, uCl: { value: 0 } };
const skyMat = new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = (projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0)).xyww; }', fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
let pm, envRT, farRT;
const depthRT = (n, type = THREE.UnsignedIntType) => { const d = new THREE.DepthTexture(n, n, type); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; return new THREE.WebGLRenderTarget(n, n, { depthTexture: d, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); };
export const LIGHTS = () => [sun, head, ...POOL];
export function buildShadows() {                             // ближняя карта солнца 2048×2048, по одной на фары и два ближних фонаря
  for (const l of LIGHTS()) { l.shadow.map?.dispose(); const n = l === sun ? 2048 : Q.lamp; l.shadow.mapSize.setScalar(n); l.shadow.map = depthRT(n); l.layers.enable(4); renderer.setRenderTarget(l.shadow.map); renderer.clear(); } renderer.setRenderTarget(null);   // пустая карта тоже должна существовать: шейдеры читают её с первого кадра
  U.tSunD.value = sun.shadow.map.depthTexture; U.tSpotD.value = [head, ...POOL].map(l => l.shadow.map.depthTexture);
}

export function buildLights() {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMat); sky.frustumCulled = false; sky.renderOrder = 9; sky.layers.set(1); scene.add(sky);
  pm = new THREE.PMREMGenerator(renderer);
  sun.castShadow = true; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.06; sun.shadow.radius = 1.6;
  // рисунок фар на дороге: две галогенные «чаши» с чёткой светотеневой границей
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); g.globalCompositeOperation = 'lighter';
  for (const x of [205, 307]) for (const [r, v, sy] of [[215, 60, 0.5], [130, 90, 0.42], [62, 120, 0.4]]) { g.save(); g.translate(x, 276); g.scale(1, sy); const q = g.createRadialGradient(0, 0, 0, 0, 0, r); q.addColorStop(0, `rgb(${v},${v},${v})`); q.addColorStop(0.5, `rgb(${v * 0.5 | 0},${v * 0.5 | 0},${v * 0.5 | 0})`); q.addColorStop(1, 'rgb(0,0,0)'); g.fillStyle = q; g.fillRect(-r, -r, r * 2, r * 2); g.restore(); }
  g.globalCompositeOperation = 'source-over'; const q = g.createLinearGradient(0, 214, 0, 262); q.addColorStop(0, 'rgba(0,0,0,.93)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 214, 512, 48); g.fillStyle = 'rgba(0,0,0,.93)'; g.fillRect(0, 0, 512, 214);
  const rr = rng(8); for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(0,0,0,${rr() * 0.12})`; g.lineWidth = 1 + rr() * 5; g.beginPath(); const x = rr() * 512; g.moveTo(x, 214); g.lineTo(256 + (x - 256) * 1.5, 512); g.stroke(); }
  head.map = new THREE.CanvasTexture(c); head.map.colorSpace = THREE.SRGBColorSpace; head.map.generateMipmaps = false; head.map.minFilter = THREE.LinearFilter;
  head.castShadow = true; head.shadow.camera.near = 0.4; head.shadow.bias = -0.0012; head.shadow.normalBias = 0.03;
  scene.add(hemi, sun, sun.target, head, head.target, tail);
  for (const l of POOL) { l.castShadow = true; l.shadow.camera.near = 0.5; l.shadow.bias = -0.0014; l.shadow.normalBias = 0.05; l.userData = { lamp: null, k: 0 }; scene.add(l, l.target); }
  for (const l of [sun, hemi, head, tail, ...POOL]) l.layers.enableAll();      // набор ламп одинаков во всех проходах, иначе three перебирает программы заново
  buildShadows();
}

// Карта теней всего города: рисуем один раз с огромным разрешением, потом забираем её у солнца себе
function bakeFar() {
  const s = sun.shadow, cam = s.camera, near = s.map, c = V3(0, 8, 0), E = HALF - 14, hide = []; farRT?.dispose(); s.map = farRT = depthRT(Q.far, THREE.UnsignedShortType); s.mapSize.setScalar(Q.far);
  sun.target.position.copy(c); sun.position.copy(c).addScaledVector(now.sun, 700); sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); cam.position.copy(sun.position); cam.lookAt(c); cam.updateMatrixWorld();
  const b = new THREE.Box3(); for (const x of [-E, E]) for (const y of [0, 74]) for (const z of [-E, E]) b.expandByPoint(V3(x, y, z).applyMatrix4(cam.matrixWorldInverse));
  Object.assign(cam, { left: b.min.x, right: b.max.x, bottom: b.min.y, top: b.max.y, near: Math.max(1, -b.max.z - 20), far: -b.min.z + 5 }); cam.updateProjectionMatrix();
  scene.traverse(o => { if (o.isMesh && o.visible && o.layers.isEnabled(4)) { hide.push(o); o.visible = false; } });   // деревья, фонари и машины попадут в ближнюю карту
  setPass(1e9, 1e9); for (const l of LIGHTS()) l.shadow.autoUpdate = l === sun; U.uFarS.value = 0; shadowPass(1); hide.forEach(o => { o.visible = true; });
  U.tFar.value = farRT.depthTexture; U.uFarM.value.copy(s.matrix); U.uFarS.value = Q.far;
  s.map = near; s.mapSize.setScalar(2048); Object.assign(cam, { left: -NEAR, right: NEAR, bottom: -NEAR, top: NEAR, near: 1, far: 420 }); cam.updateProjectionMatrix();
}
// Тени three рисует только внутри обычного кадра, поэтому запускаем пустой: этот глаз видит один слой ламп. Слой предметов
// включаем ему лишь на время самих карт, иначе все копии деревьев и столбов рисовались бы ещё раз в никуда
const eye = new THREE.PerspectiveCamera(1, 1, 0.1, 1), dot = new THREE.WebGLRenderTarget(2, 2); eye.position.set(0, 500, 0); eye.lookAt(0, 600, 1);
const maps = renderer.shadowMap, drawMaps = maps.render; let casts = 16; maps.render = (l, s, c) => { if (c === eye) c.layers.mask = casts; drawMaps.call(maps, l, s, c); if (c === eye) c.layers.set(31); };
export function shadowPass(mask = 16) { casts = mask; eye.layers.set(31); maps.needsUpdate = true; renderer.setRenderTarget(dot); renderer.render(scene, eye); renderer.setRenderTarget(null); }

// Карты теней за кадр. Каждому источнику — только предметы в радиусе его действия; два фонаря обновляются по очереди,
// выключенный свет не рисуем вовсе, а в кадрах с зеркалами заднего вида тень от фар остаётся прошлой
export let turn = 0;                                         // чётный кадр — тень фонаря, нечётный — грань куба отражений
export function castShadows() {
  const all = LIGHTS(); for (const l of all) { l.shadow.autoUpdate = false; l.shadow.needsUpdate = false; } turn = (turn + 1) & 3;
  for (const [l, R] of [[sun, 115], ...(turn & 1 && mirrors.on ? [] : [[head, 62]]), ...(turn & 1 ? [] : [[POOL[turn >> 1], 46]])]) if (l.intensity > 0.01) { setPass(R); l.shadow.needsUpdate = true; shadowPass(); }
}

export function setTime(key, rain) {
  const t = TIMES[key], P = Object.assign(now, t, { rain, key }), gray = C(0.36, 0.4, 0.45);
  P.top = t.top.clone(); P.side = t.side.clone(); P.fog = t.fog.clone(); P.fogSun = t.fogSun.clone();
  if (rain) {                                                // ливень: облака закрывают солнце, всё серее, туман гуще
    const l = (c) => c.r * 0.3 + c.g * 0.6 + c.b * 0.1; P.top.lerp(gray.clone().multiplyScalar(l(t.side) * 1.5), 0.75); P.side.lerp(gray.clone().multiplyScalar(l(t.side) * 1.9), 0.62); P.fog.lerp(gray.clone().multiplyScalar(l(t.fog) * 2.2), 0.6); P.fogSun.multiplyScalar(0.12);
    Object.assign(P, { I: t.I * 0.07, glow: t.glow * 0.1, cover: [0.16, 0.5], k: t.k * 0.72, den: t.den * 1.5, vol: t.vol * 0.95, wet: 1, exp: t.exp * 1.22, disk: 0, stars: 0, lamp: Math.max(t.lamp, 110), lit: Math.max(t.lit, 0.24), hemi: t.hemi * 0.6, neon: Math.max(t.neon, 0.5) });
  }
  U.uSunW.value.copy(P.sun); U.uFogSun.value.copy(P.fogSun); U.uWet.value = P.wet; U.uRain.value = rain ? 1 : 0; U.uLit.value = P.lit; U.uNight.value = 0.3 + 0.7 * P.neon; U.uWin.value = P.win; U.uShop.value = P.shop;
  skyU.uTop.value.copy(P.top); skyU.uSide.value.copy(P.side); skyU.uSunC.value.copy(P.c); skyU.uFog.value.copy(P.fog); skyU.uCover.value.set(...P.cover); skyU.uK.value = P.k; skyU.uGlow.value = P.glow; skyU.uStars.value = P.stars; skyU.uCl.value = Math.min(1.4, P.I * 0.105);
  scene.fog.color.copy(P.fog); scene.fog.density = P.den; renderer.toneMappingExposure = P.exp;
  sun.color.copy(P.c); sun.intensity = P.I; hemi.color.copy(P.side).lerp(P.top, 0.5); hemi.groundColor.copy(P.side).multiplyScalar(0.3); hemi.intensity = P.hemi;
  const on = P.lamp > 0; M.lampGlass.emissive.copy(P.lampC); M.lampGlass.emissiveIntensity = on ? 16 + P.lamp * 0.05 : 0; M.sign.emissiveIntensity = key === 'day' && !rain ? 0.12 : key === 'night' ? 1.5 : 1.25; M.board.emissiveIntensity = M.sign.emissiveIntensity * 0.6;
  for (const l of POOL) { l.color.copy(P.lampC); l.userData.lamp = null; }

  relight({ sunD: P.sun.clone().negate(), sunI: P.I, sunC: P.c, skyTop: P.top, skySide: P.side, skyK: P.k * P.amb, glow: P.glow * P.amb, lampI: P.lamp, lampC: P.lampC, winI: P.lit * 0.17 * P.win, winC: C(1, 0.72, 0.42), neonI: P.neon * 0.42 });
  U.uSky.value.set(GI.skySH);
  // окружение для отражений: то же небо, но без солнечного диска — его блик даёт сам источник света
  const env = new THREE.Scene(), dome = new THREE.SphereGeometry(50, 48, 24); env.add(new THREE.Mesh(dome, skyMat)); skyU.uDisk.value = 0; const old = envRT; envRT = pm.fromScene(env, 0, 0.1, 100); scene.environment = envRT.texture; old?.dispose(); dome.dispose(); skyU.uDisk.value = P.disk;
  bakeFar();
}

// Каждый кадр: ближняя карта теней едет за машиной, два настоящих фонаря переезжают к ближайшим столбам
const ax = V3(), ay = V3(), f = V3(), UP = V3(0, 1, 0), glow = C(), LAMP3 = [0xff2a18, 0xffa020, 0x30ff90].map(h => new THREE.Color(h)); let phase = 0, lit = '';
export const signals = { at: null };                         // секунды общего мира: по ним светофоры у всех игроков переключаются одновременно
// В меню и гараже два «живых» фонаря подлетают к машине и освещают её со стороны камеры и сзади: новых источников заводить не нужно
export const studio = { k: 0, a: 0 };
// Ближние фонари ищем среди сотни соседних, а не по всей карте: список обновляем, когда машина отъехала на 20 м
const hub = V3(1e6, 0, 0); let close = []; const spot = l => [0, l, l.x + l.nx * l.arm, l.z + l.nz * l.arm];
function around(p) { if ((p.x - hub.x) ** 2 + (p.z - hub.z) ** 2 > 400) { hub.set(p.x, 0, p.z); const all = LAMPS.map(spot); for (const q of all) q[0] = (q[2] - p.x) ** 2 + (q[3] - p.z) ** 2; close = all.sort((a, b) => a[0] - b[0]).slice(0, 24); } for (const q of close) q[0] = (q[2] - p.x) ** 2 + (q[3] - p.z) ** 2; return close.sort((a, b) => a[0] - b[0]); }
export const nearLamps = Array.from({ length: 6 }, () => V3(0, -100, 0));
export function updateLights(dt, focus, carPos) {
  const px = NEAR * 2 / 2048; ax.crossVectors(UP, now.sun).normalize(); ay.crossVectors(now.sun, ax);
  f.copy(ax).multiplyScalar(Math.round(focus.dot(ax) / px) * px).addScaledVector(ay, Math.round(focus.dot(ay) / px) * px).addScaledVector(now.sun, focus.dot(now.sun));   // шаг в целый тексель, чтобы тени не дрожали
  sun.target.position.copy(f); sun.position.copy(f).addScaledVector(now.sun, 200); sun.target.updateMatrixWorld();

  const by = around(carPos);
  nearLamps.forEach((v, i) => v.set(by[i][2], by[i][1].h - 0.12, by[i][3]));
  for (const s of POOL) {
    const u = s.userData, best = by.slice(0, 2), mine = best.find(b => b[1] === u.lamp);
    u.k = clamp(u.k + (mine ? dt * 3 : -dt * 4), 0, 1); if (!mine && u.k <= 0) { const n = best.find(b => !POOL.some(o => o.userData.lamp === b[1])); if (n) { u.lamp = n[1]; s.distance = n[1].big ? 50 : 30; s.position.set(n[2], n[1].h - 0.12, n[3]); s.target.position.set(n[2] + n[1].nx * 0.6, 0, n[3] + n[1].nz * 0.6); s.target.updateMatrixWorld(); } }
    const d = u.lamp ? Math.hypot(s.position.x - carPos.x, s.position.z - carPos.z) : 99; s.intensity = (u.lamp?.tun ? Math.max(now.lamp, 150) : u.lamp?.big ? now.lamp * (u.lamp.h / 8.4) ** 2 : now.lamp) * 0.95 * u.k * (u.lamp?.big ? 1 - sstep(26, 46, d) : 1 - sstep(15, 27, d));      // мачта выше, поэтому светит сильнее и дальше
    if (studio.k > 0) { const i = POOL.indexOf(s), a = studio.a + (i ? 2.7 : -0.75), r = i ? 4.2 : 4.8; s.position.set(carPos.x + Math.sin(a) * r, carPos.y + (i ? 3.6 : 4.4), carPos.z + Math.cos(a) * r); s.target.position.copy(carPos); s.target.updateMatrixWorld(); s.color.setRGB(1, i ? 0.86 : 0.95, i ? 0.7 : 0.9); s.intensity = studio.k * (i ? 150 : 105) / now.exp; u.lamp = null; u.k = 0; } else if (u.lit) s.color.copy(now.lampC); u.lit = studio.k > 0;
  }
  phase = (signals.at ?? phase + dt) % 24; const st = [0, 1].map(p => { const t = (phase + p * 12) % 24; return t < 10 ? 2 : t < 12 ? 1 : 0; }), key = st.join() + now.key;      // светофоры: 10 с зелёный, 2 с жёлтый, 12 с красный
  if (key !== lit) { lit = key; LENS.at.forEach(([ph, i], k) => LENS.mesh.setColorAt(k, st[ph] === i ? glow.copy(LAMP3[i]).multiplyScalar(now.key === 'day' ? 5 : 3.2) : glow.copy(LAMP3[i]).multiplyScalar(0.012))); LENS.mesh.instanceColor.needsUpdate = true; }
}
