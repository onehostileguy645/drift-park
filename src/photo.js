// photo.js — фоторежим: мир застыл, камера свободна. Кадр складывается из десятков проб, у каждой камера чуть сдвинута:
// на долю пикселя — выходит сглаживание, по кругу объектива — размытие фона, вместе с машиной по ходу движения — выдержка.
// Пробы набраны — рисовать больше нечего, и видеокарта отдыхает, пока человек выбирает ракурс
import * as THREE from 'three';
import { $, V3, clamp, lerp, camera, renderer, opt } from './core.js';
import { U } from './materials.js';
import { now } from './light.js';
import { shot, grade, resize, resizeTo, depthAt, refreshCube } from './post.js';
import { shutterSound } from './audio.js';
import { WHEEL_R } from './tuning.js';

const STOPS = [0, 1000, 500, 250, 125, 60, 30, 15], MM = [14, 135], DEG = Math.PI / 180, UP = V3(0, 1, 0);
// Обработка снимка: холодные тени, тёплые света, [насыщенность, контраст, вуаль, виньетка]
const LOOKS = [['Кино', [0.93, 1, 1.06], [1.05, 1, 0.94], [1.06, 1, 0, 0.42]], ['Чисто', [1, 1, 1], [1, 1, 1], [1, 1, 0, 0.12]], ['Неон', [0.86, 0.95, 1.2], [1.12, 0.93, 1.04], [1.32, 1.1, 0, 0.46]], ['Плёнка', [0.95, 1.02, 1.01], [1.07, 1, 0.86], [0.86, 0.95, 0.055, 0.4]], ['Ч/Б', [1, 1, 1], [1, 1, 1], [0, 1.18, 0, 0.5]]];
const S = { a: 0, e: 0, d: 6, mm: 24, blur: 0.25, stop: 5, roll: 0, ev: 0, look: 0, focus: null }, at = V3(), dir = V3(), eye = V3(), right = V3(), up = V3(), fp = V3(), v0 = V3(), p0 = V3(), tmp = V3();
const keys = new Set(), home = { p: V3(), q: new THREE.Quaternion(), fov: 50 }; let W, t0 = 0, spins = [], dirty = true, still = 0, busy = false, drag = null, need = 32, prev = 0;
const fract = x => x - Math.floor(x), halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const exposure = () => STOPS[S.stop] && v0.lengthSq() > 1 ? 1 / STOPS[S.stop] : 0, touch = () => { dirty = true; };

// Машина и камера в момент tau внутри выдержки: едут вместе, поэтому машина резкая, а дорога и колёса смазаны
function pose(tau) {
  const { car, light } = W; car.group.position.copy(p0).addScaledVector(v0, tau); car.wheels.forEach((w, i) => { w.spin.rotation.x = spins[i].a + spins[i].w * tau; }); car.sync(); car.blob.position.set(car.group.position.x, car.blob.position.y, car.group.position.z); light(); W.others(tau); U.uTime.value = t0 + tau;
}
function frameUp() {                                         // куда смотрит камера; сквозь землю и стены домов не пускаем
  const { blocked, ground, phys } = W, c = phys.car.pos; S.e = clamp(S.e, -1.45, 0.6); S.d = clamp(S.d, 0.6, 40); tmp.subVectors(at, c); if (tmp.length() > 45) at.copy(c).addScaledVector(tmp.normalize(), 45); at.y = Math.max(at.y, ground(at.x, at.z) + 0.05);
  dir.set(Math.sin(S.a) * Math.cos(S.e), Math.sin(S.e), Math.cos(S.a) * Math.cos(S.e)); let d = S.d; const ok = q => { eye.copy(at).addScaledVector(dir, -q); return !blocked(eye.x, eye.z) || eye.y > 26; }; while (d > 0.7 && !ok(d)) d -= 0.15;
  eye.copy(at).addScaledVector(dir, -d); eye.y = Math.max(eye.y, ground(eye.x, eye.z) + 0.14); dir.subVectors(at, eye).normalize(); right.crossVectors(dir, UP).normalize(); up.crossVectors(right, dir);
  const fov = 2 * Math.atan(12 / S.mm) / DEG, F = S.focus ? tmp.subVectors(S.focus, eye).dot(dir) : Math.max(0.5, tmp.copy(p0).setY(p0.y + 0.6).sub(eye).dot(dir) - 0.7); if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); } return Math.max(0.4, F);
}
// Одна проба из n. Дробные части трёх разных иррациональных шагов равномерно заполняют и круг объектива, и время выдержки,
// причём ровно в любой момент: снимок сразу похож на готовый и только становится чище
function sample(i, n, w, h) {
  const F = frameUp(), ap = S.blur ** 2 * 0.12, r = n > 1 ? ap * Math.sqrt(fract(0.5 + i * 0.8191725)) : 0, th = fract(0.5 + i * 0.6710436) * 6.28319, tau = (fract(0.5 + i * 0.5497005) - 0.5) * exposure(); pose(tau);
  camera.setViewOffset(w, h, halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5, w, h); fp.copy(eye).addScaledVector(dir, F); camera.position.copy(eye).addScaledVector(right, Math.cos(th) * r).addScaledVector(up, Math.sin(th) * r); camera.up.copy(UP); camera.lookAt(fp); camera.rotateZ(S.roll * DEG); camera.position.addScaledVector(v0, tau);
  W.fx.dust = exposure() * v0.length() < 0.03; shot.jit = i; shot.mute = n > 1 && !busy && i < 6; shot.dof.set(ap * 0.5 / Math.tan(camera.fov * DEG / 2) * 1.7 / Math.sqrt(n), F, camera.aspect); renderer.toneMappingExposure = now.exp * 2 ** S.ev; W.draw();
}
function grading() { const [, c, w, l] = LOOKS[S.look], u = grade.uniforms; u.uCool.value.set(...c); u.uWarm.value.set(...w); u.uLook.value.set(...l); }
const count = () => clamp(Math.round(20 + S.blur * 44 + exposure() * v0.length() * 90), 20, 72);

function labels() {
  $('p-mm').value = Math.log(S.mm / MM[0]) / Math.log(MM[1] / MM[0]); $('v-mm').textContent = Math.round(S.mm) + ' мм'; $('p-blur').value = S.blur; $('v-blur').textContent = S.blur ? Math.round(S.blur * 100) + ' %' : 'нет'; $('p-stop').value = S.stop; $('v-stop').textContent = S.stop ? '1/' + STOPS[S.stop] + ' с' : 'мгновение'; $('p-roll').value = S.roll; $('v-roll').textContent = Math.round(S.roll) + '°'; $('p-ev').value = S.ev; $('v-ev').textContent = (S.ev > 0 ? '+' : S.ev < 0 ? '−' : '') + Math.abs(S.ev).toLocaleString('ru-RU'); [...$('looks').children].forEach((b, i) => b.setAttribute('aria-pressed', i === S.look));
}
export function buildPhoto(world) {
  W = world; const on = (id, fn) => $(id).addEventListener('input', e => { fn(+e.target.value); labels(); touch(); }); on('p-mm', v => { S.mm = MM[0] * (MM[1] / MM[0]) ** v; }); on('p-blur', v => { S.blur = v; }); on('p-stop', v => { S.stop = v; }); on('p-roll', v => { S.roll = v; }); on('p-ev', v => { S.ev = v; });
  LOOKS.forEach(([name], i) => { const b = document.createElement('button'); b.textContent = name; b.addEventListener('click', () => { S.look = i; grading(); labels(); touch(); }); $('looks').append(b); });
  $('snap').addEventListener('click', snap); $('p-back').addEventListener('click', () => W.back()); $('p-show').addEventListener('click', () => fetch('/photo?show', { method: 'POST' }).catch(() => {}));
  // мышь: тянуть — вокруг, правой — вбок, колесо — ближе, щелчок — навести резкость
  const pad = $('photo'), pan = (x, y) => { at.addScaledVector(right, x).addScaledVector(up, y); }; pad.addEventListener('contextmenu', e => e.preventDefault());
  pad.addEventListener('pointerdown', e => { if (e.target !== pad || busy) return; drag = { x: e.clientX, y: e.clientY, b: e.button, far: 0 }; pad.setPointerCapture(e.pointerId); document.activeElement?.blur(); });
  pad.addEventListener('pointermove', e => { if (!drag) return; const x = e.clientX - drag.x, y = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.far += Math.abs(x) + Math.abs(y); if (drag.b) { const k = S.d * 2 * Math.tan(camera.fov * DEG / 2) / innerHeight; pan(-x * k, y * k); } else { const k = 0.0055 * Math.min(1, 34 / S.mm + 0.2); S.a -= x * k; S.e -= y * k; } touch(); });
  pad.addEventListener('pointerup', e => { if (drag && !drag.b && drag.far < 5) focusOn(e.clientX, e.clientY); drag = null; }); pad.addEventListener('pointercancel', () => { drag = null; }); pad.addEventListener('wheel', e => { if (busy) return; S.d *= Math.exp(clamp(e.deltaY, -120, 120) * 0.0012); touch(); }, { passive: true }); pad.addEventListener('dblclick', e => { if (e.target === pad) { S.focus = null; touch(); } });
}
function focusOn(x, y) { const d = depthAt(x / innerWidth, 1 - y / innerHeight); if (!(d > 0.2)) return; const c = V3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position).normalize(); S.focus = camera.position.clone().addScaledVector(c, d / Math.max(0.2, c.dot(dir))); const m = $('p-focus'); m.style.left = x + 'px'; m.style.top = y + 'px'; m.classList.remove('show'); void m.offsetWidth; m.classList.add('show'); touch(); }

export function enterPhoto() {
  const { car, phys } = W, c = phys.car; t0 = U.uTime.value; p0.copy(car.group.position); v0.set(c.body.velocity.x, 0, c.body.velocity.z); spins = car.wheels.map((w, i) => ({ a: w.spin.rotation.x, w: c.wheels[i].w })); car.blur(0, 0); W.fx.camV.copy(v0); keys.clear(); busy = false; drag = null;
  home.p.copy(camera.position); home.q.copy(camera.quaternion); home.fov = camera.fov; if (tmp.copy(p0).setY(p0.y + 0.8).distanceTo(camera.position) < 2) { const a = W.yaw() + 2.6; camera.fov = 40; camera.position.set(p0.x + Math.sin(a) * 6, p0.y + 1.3, p0.z + Math.cos(a) * 6); camera.lookAt(p0.x, p0.y + 0.6, p0.z); }      // из салона выходим наружу
  camera.getWorldDirection(dir); S.d = clamp(tmp.copy(p0).setY(p0.y + 0.6).sub(camera.position).dot(dir), 1.5, 14); at.copy(camera.position).addScaledVector(dir, S.d); S.a = Math.atan2(dir.x, dir.z); S.e = Math.asin(clamp(dir.y, -1, 1)); S.mm = clamp(12 / Math.tan(camera.fov * DEG / 2), ...MM); S.roll = 0; S.focus = null;
  shot.on = true; shot.n = 0; resize(); refreshCube(); const u = grade.uniforms; u.uSpeed.value = 0; u.uHit.value = 0; u.uAA.value = 0; grading(); labels(); $('p-saved').hidden = true; document.body.classList.remove('clean'); prev = performance.now(); touch();
}
export function leavePhoto() {
  pose(0); W.others(null); W.fx.dust = true; shot.on = false; shot.jit = 0; shot.free(); camera.clearViewOffset(); camera.position.copy(home.p); camera.quaternion.copy(home.q); camera.fov = home.fov; renderer.toneMappingExposure = now.exp; const u = grade.uniforms, [, c, w, l] = LOOKS[0]; u.uCool.value.set(...c); u.uWarm.value.set(...w); u.uLook.value.set(...l); u.uAA.value = 1; document.body.classList.remove('clean'); resize();
}
export const photoKeys = { down(c) { keys.add(c); if (c === 'KeyH') document.body.classList.toggle('clean'); if (c === 'Enter' || c === 'Space') snap(); if (c === 'KeyF') { S.focus = null; touch(); } }, up(c) { keys.delete(c); }, clear() { keys.clear(); } };
export const redrawPhoto = touch, photoBusy = () => busy;

// Вызывается каждый кадр экрана, но рисует только если есть что уточнять. Возвращает true, если рисовали
export function photoFrame(gp) {
  const t = performance.now(), dt = Math.min(0.05, (t - prev) / 1000); prev = t; if (busy) { develop(); return true; }
  const k = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0), dead = x => Math.abs(x || 0) > 0.15 ? x : 0, ax = gp?.axes || [], q = dt * (1 + S.d * 0.45) * (keys.has('ShiftLeft') ? 3 : 1), mx = k('KeyD', 'KeyA') + dead(ax[0]), mz = k('KeyW', 'KeyS') - dead(ax[1]), my = k('KeyE', 'KeyQ'), rx = dead(ax[2]), ry = dead(ax[3]), zm = (gp?.buttons[6]?.value || 0) - (gp?.buttons[7]?.value || 0) + k('ArrowDown', 'ArrowUp'), tr = k('ArrowRight', 'ArrowLeft');
  if (mx || my || mz) { at.addScaledVector(right, mx * q); at.x += Math.sin(S.a) * mz * q; at.z += Math.cos(S.a) * mz * q; at.y = clamp(at.y + my * q * 0.7, 0, 24); touch(); } if (rx || ry) { S.a -= rx * dt * 1.8; S.e -= ry * dt * 1.2; touch(); } if (Math.abs(zm) > 0.05) { S.d *= Math.exp(zm * dt * 1.6); touch(); } if (tr) { S.a += tr * dt * 1.2; touch(); }
  if (dirty) { dirty = false; shot.n = 0; still = 0; need = count(); const s = renderer.domElement; sample(0, 1, s.width, s.height); return true; }
  if (still === 0) { still = 1; shot.n = 0; } if (shot.n >= need) return false; const s = renderer.domElement; sample(shot.n, need, s.width, s.height); return true;      // камера замерла: собираем снимок заново, уже с размытием
}

// ---- съёмка: те же пробы, но крупнее и больше; по одной на кадр экрана, чтобы окно не замирало ----
let out = [0, 0], total = 0;
export function snap() { if (busy) return; const k = Math.max(2560 / innerWidth, 1); out = [Math.round(innerWidth * k / 2) * 2, Math.round(innerHeight * k / 2) * 2]; total = Math.round(count() * 1.35); busy = true; shot.n = 0; $('p-saved').hidden = true; $('snap').disabled = true; $('snap').textContent = 'Проявляю…'; resizeTo(...out); shutterSound(opt.vol); $('p-flash').classList.remove('show'); void $('p-flash').offsetWidth; $('p-flash').classList.add('show'); }
function develop() {
  sample(shot.n, total, ...out); $('snap').style.setProperty('--k', shot.n / total); if (shot.n < total) return;
  renderer.domElement.toBlob(b => { save(b); }, 'image/jpeg', 0.94); busy = false; resize(); sample(0, 1, renderer.domElement.width, renderer.domElement.height); still = 0; $('snap').disabled = false; $('snap').textContent = 'Снять'; $('snap').style.setProperty('--k', 0);
}
async function save(blob) {
  let msg, kept = false; try { const r = await fetch('/photo', { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } }); if (!r.ok) throw new Error(r.status); const j = await r.json(); msg = `Снимок сохранён: ${j.folder}`; kept = true; }
  catch { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'Drift Park.jpg'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); msg = 'Снимок скачан браузером'; }
  $('p-msg').textContent = msg; $('p-show').hidden = !kept; $('p-saved').hidden = false;
}
export const photoState = S;
