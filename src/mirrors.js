// mirrors.js — зеркала заднего вида: сами появляются на задней передаче, чтобы было видно, куда паркуешься.
// Рисуются они вместо части отражений, которые на малой скорости всё равно почти не меняются (очередь — в post.js),
// поэтому задний ход стоит столько же, сколько обычная езда. Рамки рисует страница, картинку под ними — видеокарта
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { $, renderer, scene, Q, V3, ease, setPass, closeUp } from './core.js';
import { stretch } from './coupe.js';

// x, y, z — где на машине висит «глаз», out — разворот от кормы наружу, down — наклон к земле, fov — поле зрения по высоте, градусы.
// Боковые смотрят вниз, на заднее колесо и бордюр: у настоящих машин они на задней передаче тоже опускаются.
// Средний глаз стоит над крышкой багажника, и своя машина в нём не рисуется: каркас салона и крыло ничего не закрывают
const EYES = [['m-left', 1.02, 1.04, 0.36, 12, 16, 42], ['m-mid', 0, 1.17, -2.06, 0, 12, 34], ['m-right', -1.02, 1.04, 0.36, 12, 16, 42]];
const DEG = Math.PI / 180, INSET = 2, at = V3(), size = [0, 0, 0, 0, -1], full = new THREE.Vector4();
export const mirrors = { on: false, k: 0, all: false };       // on — зеркала рисуются, k — видимость 0…1, all — обновить все три сразу
let car = null, list = [], quad, look;

export function buildMirrors(c) {
  car = c; look = new THREE.ShaderMaterial({
    uniforms: { tM: { value: null }, uS: { value: new THREE.Vector2() }, uR: { value: new THREE.Vector4() }, uK: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform sampler2D tM; uniform vec2 uS; uniform vec4 uR; uniform float uK;
      void main() {
        vec2 p = (vUv - 0.5) * uS, s = p.x > 0.0 ? uR.yz : uR.xw; float r = p.y > 0.0 ? s.x : s.y; vec2 q = abs(p) - uS * 0.5 + r; float d = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;      // расстояние до скруглённого края
        vec3 c = min(texture2D(tM, vec2(1.0 - vUv.x, vUv.y)).rgb, vec3(40.0)) * vec3(0.98, 1.06, 1.1);      // зеркало меняет местами лево и право, а стекло чуть холодит
        gl_FragColor = vec4(c * mix(0.45, 1.0, smoothstep(0.0, uS.y * 0.09, -d)), uK * clamp(0.5 - d, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  quad = new FullScreenQuad(look);
  list = EYES.map(([id, x, y, z, out, down, fov]) => {
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.08, 300); for (const l of [1, 3]) cam.layers.enable(l);
    return { el: $(id), cam, x, y, z, turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(-down * DEG, -Math.sign(x) * out * DEG, 0, 'YXZ')), rt: new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa }), box: [0, 0, 4, 4], r: new THREE.Vector4() };      // камера без поворота смотрит как раз на корму: в −z машины
  });
}

// Место и форму рамок задаёт страница. Перечитываем их, только когда меняется окно, чёткость или уровень графики
function layout() {
  const c = renderer.domElement, now = [c.width, c.height, innerWidth, innerHeight, Q.msaa]; if (now.every((v, i) => v === size[i])) return; now.forEach((v, i) => { size[i] = v; }); const k = c.width / innerWidth;
  for (const m of list) {
    const b = m.el.getBoundingClientRect(), css = getComputedStyle(m.el), w = Math.max(4, Math.round((b.width - INSET * 2) * k)), h = Math.max(4, Math.round((b.height - INSET * 2) * k));
    m.box = [Math.round((b.left + INSET) * k), Math.round(c.height - (b.bottom - INSET) * k), w, h]; m.r.set(...['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(s => Math.max(0, parseFloat(css[`border${s}Radius`]) - INSET) * k));
    if (m.rt.samples !== Q.msaa) { m.rt.dispose(); m.rt.samples = Q.msaa; } m.rt.setSize(w, h); m.cam.aspect = w / h; m.cam.updateProjectionMatrix();
  }
  mirrors.all = true;
}
export function updateMirrors(dt, want) {
  if (!want && !mirrors.on) return; if (!mirrors.on) { mirrors.on = mirrors.all = true; closeUp(12); } layout();
  mirrors.k += ((want ? 1 : 0) - mirrors.k) * ease(want ? 9 : 6, dt); if (!want && mirrors.k < 0.02) { hideMirrors(); return; } $('mirrors').style.opacity = mirrors.k.toFixed(3);
}
export function hideMirrors() { mirrors.on = false; mirrors.k = 0; closeUp(0); $('mirrors').style.opacity = 0; }

// Город из зеркала номер i. Предметы берём из набора «со всех сторон», он же служит отражениям на кузове
export function drawMirror(i) {
  const { cam, rt, x, y, z, turn } = list[i], g = car.group, { len, ride, out } = car.tuned; cam.position.copy(at.set(x + Math.sign(x) * out * 0.5, y + ride, z + stretch(z) * len)).applyMatrix4(g.matrixWorld); cam.quaternion.multiplyQuaternions(g.quaternion, turn); cam.updateMatrixWorld();
  g.visible = i !== 1; setPass(100, 60, true); renderer.setRenderTarget(rt); renderer.render(scene, cam); g.visible = true;
}
// Готовые картинки кладём поверх кадра под рамки. Тон и гамму добавляет сам three: рисуем уже на экран
export function showMirrors() {
  if (!mirrors.on) return; const u = look.uniforms, auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(null); renderer.getViewport(full); u.uK.value = mirrors.k;
  for (const m of list) { renderer.setViewport(...m.box); u.tM.value = m.rt.texture; u.uS.value.set(m.box[2], m.box[3]); u.uR.value.copy(m.r); quad.render(renderer); }
  renderer.setViewport(full); renderer.autoClear = auto;
}
