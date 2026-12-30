// remote.js — чужая машина глазами этого компьютера: упаковка положения в пакет, прогноз по последнему пакету и тело для столкновений.
// Пакет всегда из прошлого, поэтому машину рисуем там, где она уже должна быть сейчас: место + скорость + ускорение. Когда приходит
// новый пакет, ошибка прогноза не прыгает, а плавно тает. Ни графики, ни сети здесь нет, поэтому всё это проверяется в Node
import * as THREE from 'three';
import { clamp, sstep } from './util.js';
import { groundY, roadD } from './plan.js';
import { derive, STOCK, WHEEL_R as R } from './tuning.js';

export const MODES = ['play', 'pause', 'garage', 'photo'];
const MELT = 90, HOLD = 40, LONG = 0.25, QUIET = 700, ZERO = { x: 0, y: 0, z: 0 };       // мс: за сколько тает ошибка и сколько свой толчок ждёт ответа; с: дальше этого скорость не продолжаем; мс: молчание, после которого машина не твёрдая

// ---------------- пакет: 74 байта ----------------
const i16 = (v, k) => clamp(Math.round(v * k), -32767, 32767), u8 = v => clamp(Math.round(v), 0, 255);
export const SIZE = 74;
// c — машина из физики, t — часы мира в мс, x — { mode, pops, pop, pts, mult, ping }
export function packPose(t, c, x) {
  const b = new Uint8Array(SIZE), v = new DataView(b.buffer), B = c.body, p = B.position, q = B.quaternion, s = B.velocity, w = B.angularVelocity, still = x.mode === 'photo' ? 0 : 1; let o = 0;      // в фоторежиме мир у снимающего замер
  const U8 = n => { v.setUint8(o, n); o++; }, U16 = n => { v.setUint16(o, n, true); o += 2; }, U32 = n => { v.setUint32(o, n, true); o += 4; }, I16 = n => { v.setInt16(o, n, true); o += 2; }, F = n => { v.setFloat32(o, n, true); o += 4; };
  U8(1); U32(Math.max(0, Math.round(t * 10))); U8(c.jumps & 255); U8(MODES.indexOf(x.mode) | (c.rev ? 8 : 0)); F(p.x); F(p.y); F(p.z); for (const n of [q.x, q.y, q.z, q.w]) I16(i16(n, 32767));
  for (const n of [s.x, s.y, s.z]) I16(i16(n * still, 100)); for (const n of [w.x, w.y, w.z]) I16(i16(n * still, 1000)); I16(i16(c.ax * still, 100)); I16(i16(c.az * still, 100)); I16(i16(c.aw * still, 100));
  I16(i16(c.steer, 10000)); for (const w of c.wheels) I16(i16(w.w * still, 100)); for (const n of c.wheels) U8(u8((n.d + 0.1) * 900)); for (const n of [c.throttle, c.brake, c.hand, c.boost]) U8(u8(n * 255)); U8(u8(c.rpm / 40)); U8(c.gear); U8(x.pops & 255); U8(u8(x.pop * 255)); U32(Math.max(0, Math.round(x.pts))); U8(x.mult); U16(clamp(Math.round(x.ping), 0, 9999)); return b;
}
export function readPose(b) {
  if (b.length !== SIZE) return null; const v = new DataView(b.buffer, b.byteOffset, b.length); let o = 1;
  const U8 = () => v.getUint8(o++), U16 = () => { o += 2; return v.getUint16(o - 2, true); }, U32 = () => { o += 4; return v.getUint32(o - 4, true); }, I16 = k => { o += 2; return v.getInt16(o - 2, true) / k; }, F = () => { o += 4; return v.getFloat32(o - 4, true); };
  const s = { t: U32() / 10, jump: U8() }, f = U8(); s.mode = MODES[f & 3]; s.rev = !!(f & 8); s.p = [F(), F(), F()]; s.q = [I16(32767), I16(32767), I16(32767), I16(32767)]; s.v = [I16(100), I16(100), I16(100)]; s.w = [I16(1000), I16(1000), I16(1000)]; s.a = [I16(100), I16(100), I16(100)];
  s.steer = I16(10000); s.spin = [I16(100), I16(100), I16(100), I16(100)]; s.d = [0, 0, 0, 0].map(() => U8() / 900 - 0.1); s.throttle = U8() / 255; s.brake = U8() / 255; s.hand = U8() / 255; s.boost = U8() / 255; s.rpm = U8() * 40; s.gear = U8(); s.pops = U8(); s.pop = U8() / 255; s.pts = U32(); s.mult = U8(); s.ping = U16();
  return s.p.every(n => Number.isFinite(n) && Math.abs(n) < 1000) && Math.hypot(...s.q) > 0.9 ? s : null;
}

// ---------------- насколько две машины въехали друг в друга (вид сверху): больше нуля — просвет, меньше — глубина, м ----------------
const corner = (p, q, T) => { const a = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)), s = Math.sin(a), k = Math.cos(a), o = -0.04 - T.cgz; return { x: p.x + s * o, z: p.z + k * o, fx: s, fz: k, hb: T.hb, hl: T.hl }; };
export function gap(p1, q1, T1, p2, q2, T2) {
  const a = corner(p1, q1, T1), b = corner(p2, q2, T2), dx = b.x - a.x, dz = b.z - a.z; let m = -1e9;
  for (const [x, z] of [[a.fx, a.fz], [a.fz, -a.fx], [b.fx, b.fz], [b.fz, -b.fx]]) { const r = c => c.hl * Math.abs(c.fx * x + c.fz * z) + c.hb * Math.abs(c.fz * x - c.fx * z); m = Math.max(m, Math.abs(dx * x + dz * z) - r(a) - r(b)); } return m;
}

// ---------------- соперник ----------------
// c — «машина» с теми же полями, что у своей в physics.js: поэтому рисуют, дымят и звучат они одним и тем же кодом
export function createRemote(phys) {
  const body = phys.addRival(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), axis = new THREE.Vector3(), v3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), quat = () => new THREE.Quaternion();
  const c = { body: { velocity: { x: 0, y: 0, z: 0 }, angularVelocity: { x: 0, y: 0, z: 0 } }, cg: [0.47, 0], T: null, pos: new THREE.Vector3(), quat: quat(), wheels: [0, 1, 2, 3].map(() => ({ d: 0, w: 0, slip: 0, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, vx: 0, on: true, off: 0 })), steer: 0, throttle: 0, brake: 0, hand: 0, boost: 0, rpm: 850, gear: 1, rev: false, shift: 0, speed: 0, vf: 0, vl: 0, beta: 0 };
  const spot = () => ({ x: 0, y: 0, z: 0, q: quat() }), A = spot(), B = spot(), D = spot(), err = { x: 0, y: 0, z: 0, q: quat(), t: 0 }; let s = null, seen = -1e9, shown = -1e9, hits = [], ghost = true, deep = 0, solid = true, set = null, held = null, near = 1;

  // Голый прогноз: где машина из пакета s должна быть к моменту t. Дальше четверти секунды скорость уже не продолжаем, а гасим
  function guess(t, o) {
    const h = clamp((t - s.t) / 1000, -0.1, 5), u = h < LONG ? h : LONG + (1 - Math.exp(-3 * (h - LONG))) / 3, k = clamp(h, 0, 0.2), m = k * k / 2 + k * (u - Math.max(k, 0)) * (u > k ? 1 : 0);
    o.x = s.p[0] + s.v[0] * u + s.a[0] * m; o.y = s.p[1] + s.v[1] * Math.min(u, 0.1); o.z = s.p[2] + s.v[2] * u + s.a[1] * m;
    const wx = s.w[0] * Math.min(u, 0.05), wy = s.w[1] * u + s.a[2] * m, wz = s.w[2] * Math.min(u, 0.05), l = Math.hypot(wx, wy, wz); o.q.set(...s.q).normalize(); if (l > 1e-6) o.q.premultiply(q0.setFromAxisAngle(axis.set(wx / l, wy / l, wz / l), l)); return o;
  }
  // Прогноз + толчки, которые посчитали мы, а хозяин машины ещё не подтвердил, + тающая ошибка
  function at(t, o) {
    guess(t, o); let yaw = 0; for (const k of hits) { const u = (t - k.t) / 1000; if (u <= 0) continue; const e = (1 - Math.exp(-3 * u)) / 3; o.x += k.x * e; o.z += k.z * e; yaw += k.w * e; } if (yaw) o.q.premultiply(q0.setFromAxisAngle(UP, yaw));
    const e = Math.exp(-Math.max(0, t - err.t) / MELT); if (e > 0.002) { o.x += err.x * e; o.y += err.y * e; o.z += err.z * e; o.q.premultiply(q0.identity().slerp(err.q, e)); } return o;
  }
  const clear = () => { err.x = err.y = err.z = 0; err.q.identity(); hits = []; held = null; };

  const api = {
    c, body, get state() { return s; }, get ghost() { return ghost; }, get lost() { return shown - seen > 1500; },
    tune(t) { c.T = derive({ ...STOCK, ...t }); c.cg = [c.T.cgy, c.T.cgz]; phys.fit(body, c.T); },
    on() { phys.world.addBody(body); phys.rivals.add(api); },
    solid(on) { solid = on; },                               // столкновения в этом мире выключены — машины проходят насквозь
    // Новый пакет: n — состояние, now — часы мира. Что было на экране в момент shown, то на нём и останется: разница уходит в тающую ошибку
    take(n, now) {
      if (s && n.jump === s.jump && n.t <= s.t) return; const fresh = !s || n.jump !== s.jump || now - shown > 300 || now - seen > 1500; seen = now;      // опоздавший пакет ничего нового не скажет
      if (!fresh) {
        const dt = clamp((n.t - s.t) / 1000, 0, 0.2), dx = n.v[0] - s.v[0] - s.a[0] * dt, dz = n.v[2] - s.v[2] - s.a[1] * dt;
        // Почти без задержки в сети сосед может прислать результат удара раньше, чем удар случится у нас. Тогда мы ударили бы уже отскочившую машину и
        // потеряли половину толчка. Поэтому такой пакет ждёт, пока столкновение не посчитаем и мы
        if (!held && near < 0.8 && Math.hypot(dx, dz) > 1.2 && !hits.some(k => now - k.t < 150)) { held = { n, until: now + 30 }; return; } held = null;
        at(shown, D); hits = hits.filter(k => { if (n.t < k.t) return true; const l = k.x * k.x + k.z * k.z; return !(l > 1 && dx * k.x + dz * k.z > 0.4 * l) && n.t < k.t + HOLD; });      // удар виден в скорости из пакета — значит, его посчитали и там
      }
      s = n; if (fresh) { clear(); err.t = now; ghost = true; return; }
      err.x = err.y = err.z = 0; err.q.identity(); at(shown, B); err.x = D.x - B.x; err.y = D.y - B.y; err.z = D.z - B.z; err.t = shown; err.q.copy(D.q).multiply(B.q.invert()).normalize(); if (err.q.w < 0) err.q.set(-err.q.x, -err.q.y, -err.q.z, -err.q.w);
      if (Math.hypot(err.x, err.z) > 5) clear();             // такое не сглаживают: машину переставили
    },
    // ---- шаг физики: ставим тело туда, где соперник был в начале шага, со скоростью, которая приведёт его к концу шага ----
    before(t, h) {
      if (!s) { body.collisionFilterMask = 0; return; } if (held && (hits.length || t > held.until)) api.take(held.n, t); at(t - h * 1000, A); at(t, B); const v = body.velocity, w = body.angularVelocity; body.position.set(A.x, A.y, A.z); body.quaternion.set(A.q.x, A.q.y, A.q.z, A.q.w); v.set((B.x - A.x) / h, 0, (B.z - A.z) / h); q0.copy(B.q).multiply(q1.copy(A.q).invert()); w.set(0, clamp(2 * q0.y * Math.sign(q0.w || 1) / h, -12, 12), 0); if (v.length() > 130) v.set(s.v[0], 0, s.v[2]);
      const me = phys.car, g = me.T ? gap(me.body.position, me.body.quaternion, me.T, body.position, body.quaternion, c.T) : 1, away = t - seen > QUIET || s.mode === 'photo' || s.mode === 'garage' || me.ghost || !solid; near = away || ghost ? 1 : g;
      if (me.jumps !== api.met) { api.met = me.jumps; ghost = true; } if (away) ghost = true; else if (ghost && g > 0.12) ghost = false; deep = g < -0.3 ? deep + 1 : 0; if (deep > 6) ghost = true;      // только что появился прямо в нас или разошлись во мнениях, где он: пропускаем насквозь, а не выстреливаем
      body.collisionFilterMask = (away || ghost ? 0 : 2) | (away ? 0 : 4); body.aabbNeedsUpdate = true; body.updateInertiaWorld(true); set = { x: v.x, z: v.z, w: w.y };
    },
    after(t) {                                               // скорость изменилась — значит, был удар. Показываем его сразу, не дожидаясь ответа по сети
      if (!s || !set) return; const x = body.velocity.x - set.x, z = body.velocity.z - set.z, w = body.angularVelocity.y - set.w; if (Math.hypot(x, z) < 0.004 && Math.abs(w) < 0.004) return;
      const k = hits.at(-1); if (k && t - k.t < 25) { k.x += x; k.z += z; k.w += w; } else hits.push({ t, x, z, w }); if (hits.length > 24) hits.shift();
    },
    // ---- кадр: заполняем c, как это делает физика для своей машины ----
    show(t) {
      if (!s) return; shown = t; at(t, D); c.pos.set(D.x, D.y, D.z); c.quat.copy(D.q); const h = clamp((t - s.t) / 1000, 0, 0.2), calm = t - s.t > 400 ? Math.exp(-(t - s.t - 400) / 250) : 1, V = c.body.velocity, W = c.body.angularVelocity; V.x = (s.v[0] + s.a[0] * h) * calm; V.y = s.v[1] * calm; V.z = (s.v[2] + s.a[1] * h) * calm; W.x = s.w[0] * calm; W.y = (s.w[1] + s.a[2] * h) * calm; W.z = s.w[2] * calm; for (const k of hits) { const e = Math.exp(-3 * Math.max(0, t - k.t) / 1000); V.x += k.x * e; V.z += k.z * e; W.y += k.w * e; }
      v3.set(0, 0, 1).applyQuaternion(c.quat); const l = Math.hypot(v3.x, v3.z) || 1, hx = v3.x / l, hz = v3.z / l; c.vf = V.x * hx + V.z * hz; c.vl = V.x * hz - V.z * hx; c.speed = Math.hypot(c.vf, c.vl); c.beta = c.speed > 1.5 ? Math.atan2(c.vl, Math.abs(c.vf)) : 0;
      for (const k of ['steer', 'throttle', 'brake', 'hand', 'boost', 'gear', 'rev', 'rpm']) c[k] = s[k]; const cs = Math.cos(c.steer), sn = Math.sin(c.steer);
      c.wheels.forEach((w, i) => {                           // скольжение каждого колеса: те же формулы, что в physics.js, поэтому дым и следы ложатся так же, как у хозяина
        v3.set(c.T.WH[i][0], -c.T.cgy, c.T.WH[i][1] - c.T.cgz).applyQuaternion(c.quat); w.rx = v3.x; w.ry = v3.y; w.rz = v3.z; w.x = D.x + v3.x; w.z = D.z + v3.z; w.y = groundY(w.x, w.z); w.d = s.d[i]; w.on = w.d > -0.095; w.off = roadD(w.x, w.z); w.w = s.spin[i] * calm;
        const f = i < 2, dx = f ? hx * cs + hz * sn : hx, dz = f ? hz * cs - hx * sn : hz, ux = V.x + W.y * w.rz, uz = V.z - W.y * w.rx, vx = ux * dx + uz * dz, vy = ux * dz - uz * dx, den = Math.max(Math.abs(vx), Math.abs(w.w) * R, 1.6); w.vx = vx; w.slip = w.on ? Math.hypot(w.w * R - vx, vy) * sstep(0.1, 0.24, Math.hypot(w.w * R - vx, vy) / den) : 0;
      });
    },
    off() { s = null; clear(); seen = shown = -1e9; ghost = true; body.collisionFilterMask = 0; Object.assign(c.body.velocity, ZERO); phys.rivals.delete(api); phys.world.removeBody(body); },      // в одиночной игре соперников нет и в физике
  };
  api.tune(STOCK); return api;
}
