// game.js — сборка игры: загрузка, ввод, камера, эффекты от шин и ударов, меню и главный цикл
import * as THREE from 'three';
import { $, scene, camera, renderer, tick, flush, splitShared, opt, store, setQuality, V3, clamp, lerp, sstep, ease } from './core.js';
import { makeTextures } from './textures.js';
import { traceCity } from './gi.js';
import { makeMaterials, U } from './materials.js';
import { buildCity, bakeMarks, BOXES } from './city.js';
import { turnWheel } from './places.js';
import { buildLights, buildShadows, setTime, updateLights, now, studio, TIMES } from './light.js';
import { buildPost, warmUp, drawFrame, resize, grade, dyn, carView, shot, refreshCube } from './post.js';
import { buildCar, buildParked, parked, PAINTS } from './car.js';
import { buildProps, props } from './props.js';
import { createPhysics } from './physics.js';
import { garage, buildGarage, setTune } from './garage.js';
import { shop, buildShop, setShop, leave as leaveShop, lookAt, moved, escape, recolor, orb as easel } from './paintshop.js';
import { watchTasks, nearMissed } from './tasks.js';
import { buildChat, placeChat, openChat, chat } from './chat.js';
import { buildNews } from './news.js';
import { buildPhoto, enterPhoto, leavePhoto, photoFrame, photoKeys, photoBusy, photoState, redrawPhoto, snap } from './photo.js';
import { net, clock } from './net.js';
import { online, buildOnline, locked, playing } from './online.js';
import { menu, buildMenu } from './menu.js';
import { buildFx } from './fx.js';
import { mirrors, buildMirrors, updateMirrors, hideMirrors } from './mirrors.js';
import { startAudio, setVolume, pauseAudio, updateAudio, hitSound, shiftSound } from './audio.js';
import { buildMap, updateHud, updateScore, score, bank, breakCombo, bonus, toast, hint, setFps, drawBig } from './hud.js';
import { ROADS, PARK, WALK, roadD, groundY, housed, solidAt } from './plan.js';

let state = 'load', car, phys, fx, yaw = 0, fade = null, thaw = 1; const back = { garage: 'menu', photo: 'menu' }, PI = Math.PI, rand = Math.random, UP = V3(0, 1, 0);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------- ввод: клавиатура и геймпад ----------------
const keys = new Set(), pad = {}, inp = { throttle: 0, brake: 0, hand: 0, steer: 0 }; let auto = null; const inMenu = () => state === 'menu' || state === 'pause', typing = () => !!document.activeElement?.matches?.('input:not([type=range]):not([type=color])');
addEventListener('keydown', e => {
  if (inMenu() && /^Arrow/.test(e.code)) { const y = { ArrowUp: -1, ArrowDown: 1 }[e.code], x = { ArrowLeft: -1, ArrowRight: 1 }[e.code]; if (x && (typing() || document.activeElement?.type === 'range')) return; e.preventDefault(); if (y) menu.move(y); else menu.side(x); return; }      // меню: вверх и вниз по строкам, влево и вправо внутри строки
  const own = state === 'play' || state === 'photo' && !/^(INPUT|BUTTON)$/.test(document.activeElement?.tagName), motion = /^(Space|Enter|Arrow)/.test(e.code); if (motion && own) e.preventDefault(); if (e.repeat) return;
  keys.add(e.code); if (state === 'photo' && (own || !motion)) photoKeys.down(e.code); press(e.code);
});
addEventListener('keyup', e => { keys.delete(e.code); photoKeys.up(e.code); });
addEventListener('blur', () => { keys.clear(); photoKeys.clear(); if (state === 'play' && !auto) setState('pause'); });
function press(code) {
  if (state === 'load' || photoBusy()) return;
  if (state === 'garage' && typing()) { if (code === 'Escape') document.activeElement.blur(); return; } if (code === 'Escape' && state === 'garage' && escape()) return; if (code === 'KeyN' && state === 'pause' && menu.page === 'map') { setState('play'); return; } if (code === 'Escape') { if (!inMenu() || !menu.back() && state === 'pause') setState({ play: 'pause', pause: 'play', ...back }[state]); return; } if (inMenu() && (typing() || online.wait)) return;
  if (code === 'KeyP') { setState(state === 'photo' ? back.photo : 'photo'); return; } if (code === 'KeyM' && state !== 'photo') { if (state === 'garage') setState(back.garage); else openGarage(); return; } if (state !== 'play' && state !== 'photo') return;
  if (code === 'Enter' && state === 'play' && online.on) { openChat(); return; }
  if (code === 'KeyT') { const k = Object.keys(TIMES), n = k[(k.indexOf(opt.time) + 1) % k.length]; if (pick('time', n)) hint(TIMES[n].name, 2); }
  if (code === 'KeyG') { const r = !opt.rain; if (pick('rain', r)) hint(r ? 'Дождь: шины скользят сильнее' : 'Дождь закончился', 3); } if (state !== 'play') return;
  if (code === 'KeyC') { opt.cam = (opt.cam + 1) % CAMS.length; store.set('cam', opt.cam); cam.cut = true; hint('Камера: ' + CAMS[opt.cam].name, 2); }
  if (code === 'KeyR' && !(online.on && locked(clock.now()))) blackout(toRoad); if (code === 'KeyN') { setState('pause'); menu.show('map'); }
}
function readInput() {
  if (auto) { Object.assign(inp, { throttle: 0, brake: 0, hand: 0, steer: 0, pad: false }, typeof auto === 'function' ? auto(phys.car) : auto); return; }
  const k = (...c) => c.some(x => keys.has(x)) ? 1 : 0; inp.steer = k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight'); inp.throttle = k('KeyW', 'ArrowUp'); inp.brake = k('KeyS', 'ArrowDown'); inp.hand = k('Space'); inp.pad = false;
  const gp = gamepad(); if (!gp) return; const x = gp.axes[0] || 0, b = i => gp.buttons[i]?.value || 0;
  if (Math.abs(x) > 0.1) inp.steer = -Math.sign(x) * ((Math.abs(x) - 0.1) / 0.9) ** 1.3; inp.pad = b(7) > 0.02 || b(6) > 0.02; inp.throttle = Math.max(inp.throttle, b(7)); inp.brake = Math.max(inp.brake, b(6)); inp.hand = Math.max(inp.hand, b(0), b(5));
}
const gamepad = () => { const l = [...(navigator.getGamepads?.() || [])].filter(Boolean); return l.find(g => g.mapping === 'standard') || l[0]; };
// Кнопки геймпада опрашиваем каждый кадр, в меню и на паузе тоже: крестовина или стик выбирают, A нажимает, B возвращает. 12…15 — вверх, вниз, влево, вправо
function padButtons() {
  const gp = gamepad(), hit = {}; if (!gp) return; const [x = 0, y = 0] = gp.axes, stick = { 12: y < -0.6, 13: y > 0.6, 14: x < -0.6, 15: x > 0.6 }; for (const i of [0, 1, 2, 3, 9, 12, 13, 14, 15]) { const p = gp.buttons[i]?.value > 0.5 || !!stick[i]; hit[i] = p && !pad[i]; pad[i] = p; }
  if (!document.hasFocus()) return; if (hit[2]) return press('KeyP');
  if (inMenu()) { if (hit[12] || hit[13]) menu.move(hit[12] ? -1 : 1); else if (hit[14] || hit[15]) menu.side(hit[14] ? -1 : 1); else if (hit[1]) press('Escape'); else if (hit[9] && state === 'pause') setState('play'); else if (hit[0] || hit[9]) menu.press(); return; }
  if (state === 'play') { if (hit[9]) press('Escape'); else if (hit[1]) press('KeyC'); else if (hit[3]) press('KeyR'); } else if (state === 'photo') { if (hit[0]) snap(); else if (hit[1] || hit[9]) press('Escape'); } else if (hit[1]) press('Escape'); else if (hit[0] || hit[9]) setState('play');
}
for (const e of ['gamepadconnected', 'gamepaddisconnected']) addEventListener(e, () => { $('pad').hidden = !gamepad(); });

// ---------------- положение на дороге ----------------
// Ближайшая точка оси дороги: ставим машину на свою полосу и разворачиваем по ходу движения
function onRoad(x, z, a) {
  let best = null; for (const r of ROADS) if (!r.gate) for (let i = 0; i < r.pts.length - 1; i++) {
    const [ax, az] = r.pts[i], bx = r.pts[i + 1][0] - ax, bz = r.pts[i + 1][1] - az, l2 = bx * bx + bz * bz || 1, t = clamp(((x - ax) * bx + (z - az) * bz) / l2, 0, 1), px = ax + bx * t, pz = az + bz * t, d = Math.hypot(x - px, z - pz); if (!best || d < best.d) best = { d, px, pz, a: Math.atan2(bx, bz), r };
  }
  if (Math.cos(best.a - a) < 0) best.a += PI; const o = best.r.park ? 2.2 : best.r.hw * 0.42; return [best.px - Math.cos(best.a) * o, best.pz + Math.sin(best.a) * o, wrap(best.a)];
}
// Место на старте: в общем мире игроки стоят друг за другом на своей полосе, k — номер места
const drop = (...at) => { breakCombo(false); phys.place(...at); fx.breakSkids(); cam.cut = true; flip = rear = 0; }, seat = k => drop(...onRoad(-62 + 9 * k, 12, PI / 2));
// Мастерская: машину ставим на дорогу, чтобы вокруг неё было место для камеры
function openGarage() { if (state === 'menu') setState('garage'); else blackout(() => { toRoad(); setState('garage'); }); }
function toRoad() { const p = phys.car.body.position; drop(...onRoad(p.x, p.z, yaw)); }
// Переезд с карты: сразу на ближайшую дорогу к выбранному месту. Перед стартом общего заезда нельзя, как и вернуться на дорогу
function travel(x, z, a = yaw) { const wait = online.on && locked(clock.now()); setState('play'); if (wait) hint('Переехать можно будет после старта', 3); else blackout(() => drop(...onRoad(x, z, a))); }
const todo = new Set();                                       // смены настроек, которые ждут, пока экран потемнеет
function blackout(fn) { todo.add(fn); if (fade) return; $('fade').style.opacity = 1; fade = setTimeout(() => { const l = [...todo]; todo.clear(); fade = null; l.forEach(f => f()); $('fade').style.opacity = 0; }, 300); }

// ---------------- удары, искры, чистые проходы ----------------
let shake = 0, scrape = 0, flip = 0, wallT = 0, rear = 0; const hits = [], cp = V3(), nn = V3();
function listen() {
  const b = phys.car.body; b.addEventListener('collide', e => { const c = e.contact, me = c.bi === b, v = Math.abs(c.getImpactVelocityAlongNormal()); hits.push([v, e.body, b.position.x + (me ? c.ri : c.rj).x, b.position.y + (me ? c.ri : c.rj).y, b.position.z + (me ? c.ri : c.rj).z, c.ni.x * (me ? -1 : 1), c.ni.z * (me ? -1 : 1)]); });
}
function impacts(dt) {
  const c = phys.car, b = c.body, sp = c.speed;
  for (const [v, o, x, y, z, nx, nz] of hits.splice(0)) {
    const light = o.mass > 0 && o.mass < 100; if (v < 0.6) continue; hitSound(light ? v * 0.22 : v, !light); if (light) { shake = Math.max(shake, 0.06); continue; }
    shake = Math.max(shake, clamp(v / 11, 0, 1)); if (v > 2.4) breakCombo(); if (v > 1.5) fx.spark(cp.set(x, Math.max(0.12, y), z), nn.set(nx, 0, nz), Math.min(26, 5 + v * 2 | 0), 2 + v * 0.4); for (const l of phys.loose) if (l.body === o) l.hit = U.uTime.value;
  }
  let s = 0; if (c.belly > 0.004 && sp > 3) { s = sstep(2, 12, sp); if (rand() < dt * 70 * s) fx.spark(cp.set(c.bx, groundY(c.bx, c.bz) + 0.05, c.bz), nn.set(-b.velocity.x / sp, 0.1, -b.velocity.z / sp), 3, 3 + sp * 0.15); }      // низкая машина чиркнула днищем
  for (const c of phys.world.contacts) { const me = c.bi === b; if (!me && c.bj !== b) continue; const o = me ? c.bj : c.bi; if (o.mass > 0 && o.mass < 100 || sp < 3) continue; s = sstep(2, 14, sp); if (rand() < dt * 90 * s) { const r = me ? c.ri : c.rj; fx.spark(cp.set(b.position.x + r.x, Math.max(0.1, b.position.y + r.y), b.position.z + r.z), nn.set(-b.velocity.x / sp, 0, -b.velocity.z / sp), 3, 3 + sp * 0.15); } }
  scrape += (s - scrape) * ease(s > scrape ? 30 : 9, dt); shake *= Math.exp(-dt * 5); grade.uniforms.uHit.value = shake;
}
// Пройти боком впритирку к стоящей машине или стене и не задеть — награда
function nearMiss(dt) {
  const c = phys.car, p = c.body.position, s = Math.sin(yaw), k = Math.cos(yaw), t = U.uTime.value, side = Math.abs(c.beta) > 0.2 && c.speed > 7, w = c.T.hb + 0.02, e = c.T.hl - 0.04, mid = -0.04 - c.T.cgz; wallT -= dt;
  const pts = [[w, e], [-w, e], [w, -e], [-w, -e], [w, 0], [-w, 0]].map(([a, b]) => [p.x + a * k + (b + mid) * s, p.z - a * s + (b + mid) * k]);
  for (const l of phys.loose) {
    const o = l.body.position, dx = o.x - p.x, dz = o.z - p.z; if (l.o.ref.kind === 'cone') continue; if (dx * dx + dz * dz > 42) { if (l.min < 0.75 && t - (l.hit ?? -9) > 2) { bonus(300, 'Впритирку'); nearMissed(); } l.min = 9; continue; }
    if (!side) continue; const hx = l.o.ref.hx ?? 0.59, hz = l.o.ref.hz ?? 0.23, q = l.body.quaternion, a = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)), ca = Math.cos(a), sa = Math.sin(a);
    for (const [x, z] of pts) { const u = x - o.x, v = z - o.z; l.min = Math.min(l.min ?? 9, Math.hypot(Math.max(Math.abs(u * ca - v * sa) - hx, 0), Math.max(Math.abs(u * sa + v * ca) - hz, 0))); }
  }
  if (score.on && side && wallT <= 0 && housed(p.x, p.z) && Math.hypot(p.x - PARK.x, p.z - PARK.z) > PARK.r + 8) for (const [x, z] of pts.slice(2, 4)) if (WALK - roadD(x, z) < 0.8 && scrape < 0.02) { wallT = 3; bonus(500, 'Вдоль стены'); break; }
}

// ---------------- машина на экране ----------------
const g3 = V3(), ex = V3(), q4 = new THREE.Quaternion(), puff = [0, 0, 0, 0]; let gear = 1, dir, acc;      // dir — куда смотрит нос, acc — плавные ускорения для крена и камеры; считает их сама машина (car.js)
function poseCar(dt) {
  car.pose(phys.car, dt); yaw = car.yaw; lamps();
  for (const l of phys.loose) if (l.moved) { l.moved = false; q4.copy(l.body.quaternion); l.o.ref.set(g3.set(0, -l.y, 0).applyQuaternion(q4).add(l.body.position), q4); }
}
const lamps = () => { const c = phys.car; car.lights(now.lamp ? (state === 'garage' ? 0.25 : now.key === 'night' || now.rain ? 1 : 0.6) : 0, c.brake > 0.1 && state !== 'menu' && state !== 'garage' ? 1 : 0, c.rev); };

// ---------------- камера ----------------
const CAMS = [{ name: 'за машиной, рядом', d: 5.3, h: 1.62, up: 0.9, fov: 56 }, { name: 'за машиной, подальше', d: 7.6, h: 2.7, up: 0.95, fov: 54 }, { name: 'с капота', hood: true, fov: 66 }, { name: 'закреплена сзади на машине', fix: true, d: 4.9, fov: 58 }], cam = { a: 0, k: 1, y: 0, d: 0, cut: true, orbit: 2.2 }, eye = V3(), aim = V3();
// Камеру загораживают дома и крупные постройки. В жилых кварталах всё, что за линией фасадов, — дом или закрытый двор; если машина сама заехала во двор, смотрим только на стены
const yard = (x, z) => housed(x, z) && roadD(x, z) > WALK - 0.5 && Math.hypot(x - PARK.x, z - PARK.z) > PARK.r, blocked = (x, z) => solidAt(x, z) > 0 || yard(x, z) && !yard(phys.car.pos.x, phys.car.pos.z);
function moveCamera(dt) {
  const c = phys.car, p = car.group.position, t = U.uTime.value, k = sstep(2, 26, c.speed), M = CAMS[opt.cam] || CAMS[0]; let fov = M.fov + 11 * sstep(10, 45, c.speed), roll = 0; camera.up.copy(UP);
  // покачивание: на месте — дыхание оператора, на ходу — дорожная дрожь
  const bx = Math.sin(t * 1.1) * 0.012 + Math.sin(t * 8.3) * 0.009 * k, by = Math.sin(t * 1.7 + 1) * 0.01 + (Math.sin(t * 11.3) * 0.011 + Math.sin(t * 17.9 + 2) * 0.006) * k, jx = (rand() - 0.5) * shake * 0.3, jy = (rand() - 0.5) * shake * 0.24;
  if (state === 'menu') {                                    // облёт машины; она стоит правее, потому что слева меню
    cam.orbit += dt * 0.055; const a = yaw + cam.orbit, s = innerWidth > 900 ? 1.35 : 0; eye.set(p.x + Math.sin(a) * 6.1, p.y + 1.15 + Math.sin(t * 0.13) * 0.25, p.z + Math.cos(a) * 6.1); aim.set(p.x - Math.cos(a) * s, p.y + 0.62, p.z + Math.sin(a) * s); fov = 46; studio.a = a; cam.cut = true;
  } else if (state === 'garage' && shop.on) { studio.a = lookAt(dt, p, yaw, eye, aim, blocked); fov = 42; cam.cut = true;
  } else if (state === 'garage') {                           // камера сама показывает ту деталь, которую сейчас настраивают; мышью её можно увести
    if (orb.look !== garage.look) { orb.look = garage.look; const [a, h, d, z] = VIEWS[orb.look], near = [a, -a].map(q => orb.a + wrap(q - orb.a)).sort((p, q) => Math.abs(p - orb.a) - Math.abs(q - orb.a))[0]; Object.assign(orb.to, { a: near, h, d, z }); }
    if (cam.cut === 2) Object.assign(orb, orb.to); cam.cut = true; const j = ease(4.5, dt); for (const q of ['a', 'h', 'd', 'z']) orb[q] += (orb.to[q] - orb[q]) * j; orb.live = Math.abs(orb.to.a - orb.a) + Math.abs(orb.to.d - orb.d) + Math.abs(orb.to.h - orb.h) > 0.01;
    const a = yaw + orb.a, s = innerWidth > 900 ? orb.d * 0.2 : 0, cx = p.x + Math.sin(yaw) * orb.z, cz = p.z + Math.cos(yaw) * orb.z; let d = orb.d; while (d > 2 && blocked(cx + Math.sin(a) * d, cz + Math.cos(a) * d)) d -= 0.1;
    eye.set(cx + Math.sin(a) * d, p.y + orb.h, cz + Math.cos(a) * d); aim.set(cx - Math.cos(a) * s, p.y + lerp(0.62, 0.42, sstep(4.6, 3.4, orb.d)) - clamp(1 - innerHeight / 900, 0, 0.4) * 0.6, cz + Math.sin(a) * s); fov = 42; studio.a = a;
  } else if (M.hood) {
    eye.set(bx * 0.6 + jx, 1.19 + by * 0.8 + jy, 0.86 + car.tuned.len * 0.45); aim.set(bx * 0.3, 1.07 + by * 0.3, 9); const m = car.body.matrixWorld; car.group.updateMatrixWorld(); eye.applyMatrix4(m); aim.applyMatrix4(m); roll = -acc.l * 0.0015;
  } else if (M.fix) {                                         // камера на жёсткой штанге: повторяет за кузовом всё — занос, крен, клевки и кочки
    car.group.updateMatrixWorld(); const m = car.body.matrixWorld, tail = 0.5 + car.tuned.len / 2; let f = 1; if (cam.cut) cam.k = 1; while (f > 0.3 && (eye.set(0, 1.7, -tail - M.d * f).applyMatrix4(m), blocked(eye.x, eye.z))) f -= 0.05; cam.k += (f - cam.k) * ease(f < cam.k ? 14 : 3, dt);
    eye.set(jx, 1.7 + (1 - cam.k) * 0.5 + jy, -tail - M.d * cam.k).applyMatrix4(m); aim.set(0, 0.92, 3.4).applyMatrix4(m); camera.up.set(0, 1, 0).transformDirection(m);
  } else {
    const v = c.body.velocity, go = c.vf > 2.5 ? sstep(2.5, 9, c.speed) : 0, want = yaw + wrap(Math.atan2(v.x, v.z) - yaw) * 0.62 * go; if (cam.cut) { cam.a = want; cam.k = 1; cam.y = p.y; cam.d = 0; }
    cam.a += wrap(want - cam.a) * ease(5.2, dt); cam.y += (p.y - cam.y) * ease(9, dt); cam.d += (clamp(acc.f * 0.055, -0.5, 0.6) - cam.d) * ease(3, dt);
    const s = Math.sin(cam.a), q = Math.cos(cam.a), d = M.d + cam.d + 0.9 * k; let f = 1; while (f > 0.35 && blocked(p.x - s * d * f, p.z - q * d * f)) f -= 0.05; cam.k += (f - cam.k) * ease(f < cam.k ? 14 : 3, dt); const e = d * cam.k;
    eye.set(p.x - s * e + q * (bx + jx), cam.y + M.h + (1 - cam.k) * 1.1 + by + jy, p.z - q * e - s * (bx + jx)); aim.set(p.x + s * 2.4 + dir.x * 0.5, cam.y + M.up + by * 0.4, p.z + q * 2.4 + dir.z * 0.5); roll = -acc.l * 0.0021 + Math.sin(t * 0.9) * 0.002;
  }
  camera.position.copy(eye); camera.lookAt(aim); camera.rotateZ(roll + jx * 0.06); if (Math.abs(camera.fov - fov) > 0.02) { camera.fov = cam.cut ? fov : camera.fov + (fov - camera.fov) * ease(4, dt); camera.updateProjectionMatrix(); }
  if (state !== 'menu') cam.cut = false; grade.uniforms.uSpeed.value = state === 'play' ? sstep(14, 46, c.speed) * (M.hood ? 1.3 : 1) : 0;
}

// Ракурсы гаража: [угол от носа, высота камеры, расстояние, сдвиг вдоль машины]
const VIEWS = { side: [1.5, 0.95, 6.6, 0], low: [1.25, 0.42, 6, 0], front: [0.55, 0.95, 5.9, 0.3], nose: [0.16, 0.5, 5.4, 0.5], rear: [2.55, 1.55, 5.8, -0.4], tail: [2.85, 0.75, 5.6, -0.6], wheelF: [1.08, 0.62, 3.9, 0.75], wheelR: [2.05, 0.65, 3.9, -1.2] };
const orb = { a: 1, h: 1, d: 6.6, z: 0, look: '', live: false, to: { a: 1, h: 1, d: 6.6, z: 0 } };
function dragGarage() {
  const g = $('garage'); let hold = null; g.addEventListener('pointerdown', e => { if (e.target === g) { hold = [e.clientX, e.clientY]; g.setPointerCapture(e.pointerId); } }); g.addEventListener('pointerup', () => { hold = null; }); g.addEventListener('pointercancel', () => { hold = null; });
  g.addEventListener('pointermove', e => { if (!hold) return; orb.to.a -= (e.clientX - hold[0]) * 0.007; orb.to.h = clamp(orb.to.h + (e.clientY - hold[1]) * 0.009, 0.2, 3.6); hold = [e.clientX, e.clientY]; }); g.addEventListener('wheel', e => { if (e.target === g) orb.to.d = clamp(orb.to.d * Math.exp(e.deltaY * 0.001), 3, 9); }, { passive: true });
}

// ---------------- один кадр игры ----------------
// В общем мире паузы нет: пока открыто меню или гараж, машина стоит на ручнике, а всё остальное продолжается. Перед стартом можно погазовать, но не уехать
const focus = V3(), IDLE = { throttle: 0, brake: 0, hand: 1, steer: 0 };
function update(dt) {
  U.uTime.value += dt; const c = phys.car, live = state === 'play', shared = online.on, t = shared ? clock.now() : 0; if (live) readInput();
  phys.step(dt, !live ? IDLE : shared && locked(t) ? { ...IDLE, throttle: inp.throttle, steer: inp.steer } : inp, t); if (shared) online.tick(dt, t, state); poseCar(dt);
  if (live || shared) {
    fx.tyres(dt, c, dir, puff, garage.tune.width); impacts(dt); if (live) nearMiss(dt); const off = c.wheels.filter(w => w.off > 1.2).length; updateScore(dt, Math.abs(c.beta) * 57.3, c.speed * 3.6, live && (c.vf > 0 || c.rev) && off < 4 && c.air < 4 && (!shared || playing(t)), c.T.pts); watchTasks(dt, c, Math.abs(c.beta) * 57.3, c.speed * 3.6, live && (c.vf > 0 || c.rev) && off < 4 && c.air < 4, now.rain); if (score.on && score.pts > 60) hint('');
    if (c.gear !== gear) { gear = c.gear; shiftSound(); }
    const pop = updateAudio(c, dt, { rain: now.rain, wet: now.wet, inside: !!CAMS[opt.cam]?.hood, scrape }); if (pop > 0) online.popped(pop); if (pop > 0.3) for (const p of car.pipes) if (rand() < 0.3 + pop) fx.flame(ex.copy(p).applyMatrix4(car.group.matrixWorld), nn.copy(dir).negate(), 0.2 + pop * 0.5 + rand() * 0.2);      // пламя — только вместе с сильным хлопком и не всегда из обеих сторон
    flip = g3.set(0, 1, 0).applyQuaternion(car.group.quaternion).y < 0.35 ? flip + dt : 0; if (flip > 1.6 || c.body.position.y < -3) toRoad();
  }
  if (live) { updateHud(dt, c, yaw, shared ? online.dots() : undefined); rear = c.rev ? 3 : c.vf > 6 ? 0 : rear - dt; updateMirrors(dt, rear > 0 && !score.on); }      // после заднего хода зеркала горят ещё три секунды: при парковке ездят вперёд-назад
  turnWheel(U.uTime.value); moveCamera(dt); if (shared) { camera.updateMatrixWorld(); online.frame(dt, t); } fx.update(dt); render(dt);
}
// Окно свёрнуто или открыт фоторежим: кадров нет, но для остальных мы всё ещё в мире — физика и рассылка идут и так
function unseen(t) { const dt = clamp((t - drawn) / 1000, 0, 0.1), w = clock.now(); drawn = t; if (state !== 'photo') { phys.step(dt, IDLE, w); online.show(w); } online.tick(dt, w, state); }
setInterval(() => { const t = performance.now(); if (online.on && t - last > 120) unseen(t); }, 50);
function render(dt) { scene.updateMatrixWorld(); camera.updateMatrixWorld(); camera.getWorldDirection(focus).setY(0).normalize().multiplyScalar(30).add(camera.position); updateLights(dt, focus, phys.car.pos); drawFrame(dt); if (state === 'garage') moved(); }
// Картинка машины для списка скинов: один кадр с удачного места, следом сразу обычный, поэтому на экране подмены не видно
function portrait() {
  const c = document.createElement('canvas'), a = yaw + 0.95, p = car.group.position, keep = [camera.position.clone(), camera.quaternion.clone(), camera.fov], v = renderer.domElement, k = Math.min(v.width / 288, v.height / 162); c.width = 288; c.height = 162;
  camera.position.set(p.x + Math.sin(a) * 6, p.y + 1.5, p.z + Math.cos(a) * 6); camera.up.copy(UP); camera.lookAt(p.x, p.y + 0.6, p.z); camera.fov = 34; camera.updateProjectionMatrix(); render(0); c.getContext('2d').drawImage(v, (v.width - 288 * k) / 2, (v.height - 162 * k) / 2, 288 * k, 162 * k, 0, 0, 288, 162);
  camera.position.copy(keep[0]); camera.quaternion.copy(keep[1]); camera.fov = keep[2]; camera.updateProjectionMatrix(); render(0); return c.toDataURL('image/jpeg', 0.82);
}

// Разрешение подстраивается под видеокарту: не успеваем за 60 кадров — рисуем меньше пикселей
const perf = { t: 0, n: 0, js: 0, slow: 0, calm: 0, wait: 0, top: 1 };
// Автоматическая чёткость: если больше 5 % кадров не успели, картинка считается чуть мельче. Обратно поднимаем
// редко, после восьми ровных секунд, потому что смена размера пересоздаёт все буферы и сама даёт короткий рывок.
// Один опоздавший кадр за секунду — не повод: его даёт и сама Windows. Первые две секунды езды не считаем.
// js — сколько кадр занял у процессора: если не успевает он, мельче рисовать бесполезно, и чёткость не трогаем
function pace(ms, js) {
  perf.t += ms; perf.js += js; perf.n++; if (ms > 22) perf.slow++; if (perf.t < 1000) return; const bad = perf.slow / perf.n, cpu = perf.js / perf.n > 11.5; setFps(Math.round(perf.n * 1000 / perf.t) + ' к/с'); perf.t = perf.n = perf.js = perf.slow = 0; if (state !== 'play' || perf.wait-- > 0) return;
  const low = cpu ? 0.85 : 0.68; if (bad > 0.05 && dyn.k > low) { perf.top = dyn.k - 0.03; dyn.k = Math.max(low, dyn.k * (bad > 0.4 ? 0.82 : 0.92)); perf.wait = 1; perf.calm = 0; store.set('sharp', dyn.k); resize(); }
  else if (bad > 0.02) perf.calm = 0; else if (++perf.calm >= 8 && dyn.k < Math.min(1, perf.top) - 0.01) { dyn.k = Math.min(1, perf.top, dyn.k + 0.07); perf.wait = 1; perf.calm = 0; store.set('sharp', dyn.k); resize(); }
}
// Меню и гараж идут вполсилы, пауза перерисовывается только после перемен, фоторежим сам знает, когда хватит: ноутбук отдыхает
let last = 0, drawn = 0, awake = 0; const wake = (ms = 700) => { awake = Math.max(awake, performance.now() + ms); };
function loop(t) {
  requestAnimationFrame(loop); const ms = t - last; last = t; if (state === 'load' || auto?.manual) return; padButtons(); const shared = online.on; if (state === 'photo') { if (shared) unseen(t); photoFrame(gamepad()); return; } if (state === 'pause' && !shared) { if (t < awake) render(0); return; }
  if (state !== 'play' && !shared && t > awake && !(state === 'garage' && (shop.on ? easel : orb).live) && t - drawn < 30) return; const dt = clamp((t - drawn) / 1000, 0, shared ? 0.1 : 0.05), a = performance.now(); drawn = t; thaw = Math.min(1, thaw + dt * 0.9); update(dt * thaw); if (ms < 250) pace(ms, performance.now() - a);
}

// ---------------- меню ----------------
function setState(s) {
  const was = state; if (s === was) return; if (was === 'photo') { leavePhoto(); if (late !== null) { seat(late); late = null; } } if (s === 'photo') back.photo = was; if (s === 'garage' && was !== 'photo') { back.garage = was === 'play' ? 'pause' : was; orb.look = ''; cam.cut = 2; }
  state = s; $('screen').hidden = s !== 'menu' && s !== 'pause'; $('garage').hidden = s !== 'garage'; $('photo').hidden = s !== 'photo'; $('hud').hidden = s !== 'play'; placeChat(online.on && s !== 'photo', s !== 'play'); if (s !== 'play') hideMirrors(); if (s === 'menu' || s === 'pause') menu.open(s === 'menu' ? 'home' : 'pause'); else menu.close(); phys.car.ghost = s === 'garage'; wake(1500); studio.k = s === 'garage' ? 1 : s === 'menu' ? 0.55 : s === 'photo' && (was === 'garage' || was === 'menu') ? studio.k : 0; thaw = was === 'photo' && s === 'play' && !online.on ? 0.06 : 1; if (s === 'photo') { keys.clear(); enterPhoto(); } if (s === 'garage') { setShop(shop.on); $('drive').focus(); } else if (was === 'garage') leaveShop();
  pauseAudio(online.on ? s === 'photo' : s !== 'play'); if (s === 'pause') keys.clear();
  if (s === 'play') { perf.wait = 2; document.activeElement?.blur(); startAudio(opt.vol); if (!setState.met) { setState.met = true; cam.cut = true; hint('Разгонитесь, поверните и коротко дёрните ручник пробелом. Дальше держите газ. Долгое нажатие останавливает машину', 11); } }
}
const applyTime = () => { setTime(opt.time, opt.rain); phys.car.wet = now.wet; phys.car.grip = 1 - 0.22 * now.wet * now.wet; refreshCube(); redrawPhoto(); wake(1500); };
const applyTune = t => { phys.tune(t); car.tune(t, phys.car.T); online.dressed(); wake(); };
function pick(k, v) {                                       // единая точка смены настроек: из меню и с клавиш
  if (opt[k] === v && (k !== 'paint' || shop.skin.color === null)) return false; if (online.on && (k === 'time' || k === 'rain')) { if (online.host) online.rules({ [k]: v }); else hint('Время и погоду выбирает хозяин мира', 3); return online.host; } opt[k] = v; store.set(k, v); mark(); wake(1500);
  if (k === 'time' || k === 'rain') blackout(applyTime); if (k === 'q') blackout(() => { setQuality(v); dyn.k = 0.85; perf.top = 1; buildPost(); buildShadows(); applyTime(); }); if (k === 'assist') phys.car.assist = !!v; if (k === 'paint') { recolor(); mark(); online.dressed(); } if (k === 'vol') setVolume(v); return true;
}
const SEG = { time: ['time', v => v], weather: ['rain', v => v === '1'], quality: ['q', v => v], assist: ['assist', v => +v], paints: ['paint', v => +v], gpaints: ['paint', v => +v] };
function mark() { const guest = online.on && !online.host; $('set-note').textContent = guest ? 'Время и погоду в этом мире выбирает хозяин.' : ''; for (const [id, [k, f]] of Object.entries(SEG)) for (const b of $(id).children) { b.setAttribute('aria-pressed', f(b.dataset.v) === opt[k] && (k !== 'paint' || shop.skin.color === null)); b.disabled = guest && (k === 'time' || k === 'rain'); } }
function buildSettings() {
  PAINTS.forEach(([name, hex], i) => { const b = document.createElement('button'); b.dataset.v = i; b.title = name; b.setAttribute('aria-label', name); b.style.background = '#' + hex.toString(16).padStart(6, '0'); $('paints').append(b); $('gpaints').append(b.cloneNode()); });
  for (const [id, fn] of [['drive', () => setState('play')], ['g-back', () => setState(back.garage)]]) $(id).addEventListener('click', fn); dragGarage(); document.addEventListener('pointerup', e => { if (state === 'photo' && e.target.closest?.('button, input')) setTimeout(() => document.activeElement?.blur()); });      // после щелчка пробел снова снимает, а не жмёт кнопку
  for (const [id, [k, f]] of Object.entries(SEG)) $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (b) pick(k, f(b.dataset.v)); });
  $('vol').value = opt.vol; $('vol').addEventListener('input', e => pick('vol', +e.target.value)); mark();
}

// ---------------- общий мир: что игра делает по его просьбе ----------------
let late = null; const calm = fn => { if (photoBusy()) setTimeout(() => calm(fn), 120); else blackout(fn); };      // late — место на старте, если заезд начался, пока открыт фоторежим; calm — дать снимку проявиться
// Предметы к этому моменту уже вернулись на места, а машина переедет на старт, только когда экран потемнеет. До тех пор физика стоит: иначе машина,
// оказавшись внутри вернувшегося предмета, выстрелила бы им через полгорода
const world = {
  // в чужом мире время и погода его, а не свои: в сохранённые настройки их не пишем
  weather() { if (!online.on) return; opt.time = online.world.time; opt.rain = online.world.rain; mark(); blackout(applyTime); },
  spawn(k) { if (state === 'photo') { late = k; return; } phys.still = true; blackout(() => seat(k)); },
  enter(k) { phys.still = true; calm(() => { if (!online.on) return; opt.time = online.world.time; opt.rain = online.world.rain; mark(); applyTime(); setState('play'); seat(k); hint(online.host && !online.players.size ? 'Мир открыт. Адрес для друзей написан на паузе: Esc' : 'Enter — написать в чат', 8); }); },
  quit(note) { late = null; phys.still = true; calm(() => { mark(); applyTime(); setState('menu'); menu.open('home', note); seat(0); }); },
  changed() { menu.changed(); if (state === 'photo') redrawPhoto(); }, refused: t => menu.refused(t),
};

(async () => {
  window.booted = true; await tick('Рисую текстуры асфальта, стен и металла…', 0.05); await makeTextures(); await tick('Считаю отражённый свет улиц…', 0.35); traceCity(); await tick('Строю город…', 0.5); makeMaterials(); buildCity(); flush(); bakeMarks();
  await tick('Собираю машину…', 0.62); buildLights(); car = buildCar(); buildParked(); buildProps(); flush(); carView.obj = car.group; ({ dir, acc } = car);
  await tick('Расставляю физику…', 0.72); phys = createPhysics({ statics: BOXES, parked, props }); phys.car.assist = !!opt.assist; for (const l of phys.loose) l.moved = true; listen(); buildMap(); buildPost(); buildMirrors(car); fx = buildFx(); seat(0); splitShared(); applyTime(); resize(); buildGarage(applyTune); applyTune(garage.tune); buildShop({ car, wake, portrait, stock: () => (PAINTS[opt.paint] || PAINTS[0])[1], wore() { mark(); online.painted(); } }); buildSettings(); buildOnline({ phys, fx, ...world });
  buildMenu({ travel, map: hot => drawBig(phys.car.pos.x, phys.car.pos.z, yaw, online.on ? online.dots() : [], hot), solo: () => setState('play'), resume: () => setState('play'), tune: openGarage, photo: () => setState('photo'), leave() { if (online.on) online.leave(); else blackout(() => { seat(0); setState('menu'); }); } });
  buildPhoto({ car, phys, fx, blocked, ground: groundY, light: lamps, yaw: () => yaw, others: online.expose, draw() { fx.update(0); render(0); }, back: () => setState(back.photo) });
  await tick('Готовлю шейдеры, это самый долгий шаг…', 0.8); poseCar(0); camera.position.set(-68, 2, 6); render(0.016); await warmUp(); scene.matrixWorldAutoUpdate = false; state = 'menu'; studio.k = 0.55; mirrors.on = mirrors.all = true; for (let i = 0; i < 3; i++) { await tick('Готовлю шейдеры, это самый долгий шаг…', 0.9 + i * 0.05); update(1 / 60); } hideMirrors();
  $('load').hidden = true; menu.open('home'); buildNews({ idle: () => inMenu() && !online.on, open: p => { if (state === 'menu') menu.show(p); } }); addEventListener('resize', () => { if (photoBusy()) return; resize(); redrawPhoto(); wake(); }); requestAnimationFrame(t => { last = t; loop(t); });
  // управление из консоли: игра без ручного ввода, для проверок
  buildChat({ say: online.chat, opened: () => keys.clear() });
window.game = { shop, chat, online, menu, net, clock, phys, car, parked, props, fx, opt, now, score, cam, orb, dyn, shot, garage, setTune, photo: photoState, redrawPhoto, snap, press, renderer, scene, camera, setState, pick, resize, render, onRoad, U, get state() { return state; }, get yaw() { return yaw; }, drive(a) { auto = a; }, step(n, dt = 1 / 60) { for (let i = 0; i < n; i++) update(dt); const g = renderer.getContext(), b = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); } };
})().catch(e => { console.error(e); window.dead('Не удалось запустить игру: ' + e.message); });
