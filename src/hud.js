// hud.js — приборы и очки: тахометр, карта, серия заносов
import { $, store, clamp, TAU, sstep } from './core.js';
import { ROADS, LOT, HALF, PLAZA, ISLAND, AREAS, COAST, TUNNEL, WHEEL, TOWER, CRANES, STAND, zone } from './plan.js';
import { COLORS } from './board.js';

const cache = {}, text = (id, v) => { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } };
export const fmt = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
export function toast(msg, color = '#ece7dc') { const t = $('toast'); t.textContent = msg; t.style.color = color; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); }
export function hint(msg, sec = 7) { const h = $('hint'); h.textContent = msg; h.style.opacity = msg ? 1 : 0; clearTimeout(hint.t); if (msg) hint.t = setTimeout(() => { h.style.opacity = 0; }, sec * 1000); }

// ---- очки: чем больше угол и скорость, тем быстрее растёт серия; множитель даёт время без перерыва ----
const GRACE = 1.4, NAMES = [[30000, 'Легендарный занос'], [14000, 'Безумный занос'], [6000, 'Отличный занос'], [2000, 'Хороший занос'], [0, 'Занос']];
// total — всего очков, best — личный рекорд серии (он сохраняется), round — лучшая серия в этом заезде по сети
export const score = { total: 0, round: 0, best: store.get('best', 0), pts: 0, chain: 0, grace: 0, on: false, mult: 1, long: 0 };
const clear = () => Object.assign(score, { pts: 0, chain: 0, grace: 0, on: false, mult: 1 });
export function bank() {
  const p = Math.round(score.pts); if (p >= 100) {
    score.total += p; score.round = Math.max(score.round, p); const rec = p > score.best; if (rec) { score.best = p; store.set('best', p); } toast(`${rec ? 'Новый рекорд' : NAMES.find(n => p >= n[0])[1]} +${fmt(p)}`, rec ? '#f5a742' : '#ece7dc');
  } clear();
}
export function resetScore() { clear(); score.total = score.round = shown = 0; }
export function breakCombo(say = true) { if (score.on && score.pts > 300 && say) toast('Серия сорвана', '#ff5a36'); clear(); }
export function bonus(pts, msg) { if (score.on) { score.pts += pts * score.mult; score.grace = GRACE; toast(`${msg} +${fmt(pts * score.mult)}`); } }
// worth — множитель привода: на переднем держать занос труднее, и стоит он дороже
export function updateScore(dt, deg, kmh, ok, worth = 1) {
  const s = score; if (ok && deg > 11 && deg < 100 && kmh > 14) { s.on = true; s.grace = GRACE; s.chain += dt; s.mult = Math.min(8, 1 + Math.floor(s.chain / 2.4)); s.pts += deg ** 1.15 * (kmh / 40) ** 1.2 * 3.2 * s.mult * worth * dt; }
  else if (s.on && (s.grace -= dt) <= 0) bank();
}

// ---- карта: город рисуем один раз, потом только поворачиваем картинку ----
let city; const MS = 2;
// Приметы города на карте: по ним легче понять, куда ехать
const SPOTS = [[LOT.x, LOT.z, '#f5a742'], [WHEEL.x, WHEEL.z, '#ff5a9a'], [TOWER.x, TOWER.z, '#ff4a30'], [CRANES[1].x, CRANES[1].z, '#4ab0ff'], [-10, -306, '#8affc0'], [STAND.x + 18, STAND.z, '#ffe08a']];
export function buildMap() {
  city = document.createElement('canvas'); city.width = city.height = HALF * 2 * MS; const g = city.getContext('2d'); g.setTransform(MS, 0, 0, MS, HALF * MS, HALF * MS); g.lineCap = g.lineJoin = 'round';
  g.fillStyle = 'rgba(52,96,120,.75)'; g.beginPath(); COAST.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.lineTo(HALF, HALF); g.lineTo(-HALF, HALF); g.fill();
  for (const r of ROADS) { g.strokeStyle = r.kind === 'track' ? '#e08a5a' : r.kind === 'pass' ? '#9fc79a' : '#c9c4b8'; g.lineWidth = r.hw * 2; g.beginPath(); r.pts.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.stroke(); }
  g.fillStyle = '#c9c4b8'; g.beginPath(); g.arc(0, 0, PLAZA, 0, TAU); g.fill(); for (const { o } of AREAS) g.fillRect(o.x - o.w, o.z - o.d, o.w * 2, o.d * 2);
  g.fillStyle = 'rgba(20,22,26,.55)'; g.fillRect(TUNNEL.x - TUNNEL.w, TUNNEL.z0, TUNNEL.w * 2, TUNNEL.z1 - TUNNEL.z0); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(0, 0, ISLAND, 0, TAU); g.fill();
}
// Большая карта на паузе. TRIPS — куда можно сразу переехать: [название, x, z, куда смотрит машина, где подписать]
export const TRIPS = [['Старый город', -62, 12, 1.57, 0, -52], ['Набережная', -300, 306, 1.4, -120, 300], ['Порт', 225, 215, 0.9, 336, 262], ['Ночной квартал', 344, -170, 0, 268, -150], ['Аэродром', -380, -352, 1.57, 0, -352], ['Автодром', -228, 96, 0, -300, 176], ['Серпантин', -294, -10, 3.14, -300, -92], ['Тоннель', -407, -24, 3.14, -400, -134]];
export function drawBig(x, z, a, others, hot = -1) {
  const c = $('bigmap'), g = c.getContext('2d'), k = c.width / (HALF * 2), at = (x, z) => [(x + HALF) * k, (z + HALF) * k]; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.globalAlpha = 0.72; g.drawImage(city, 0, 0, c.width, c.height); g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'middle';
  TRIPS.forEach(([name, , , , tx, tz], i) => { const [u, v] = at(tx, tz); g.font = `${i === hot ? 700 : 500} ${i === hot ? 30 : 25}px Bahnschrift, "Segoe UI", sans-serif`; g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = 'rgba(8,9,11,.85)'; g.strokeText(name, u, v); g.fillStyle = i === hot ? '#f5a742' : '#ece7dc'; g.fillText(name, u, v); });
  const mark = (x, z, a, col, s) => { g.save(); g.translate(...at(x, z)); g.rotate(Math.PI - a); g.beginPath(); g.moveTo(0, -15 * s); g.lineTo(10 * s, 12 * s); g.lineTo(0, 7 * s); g.lineTo(-10 * s, 12 * s); g.closePath(); g.fillStyle = col; g.strokeStyle = '#0b0c0e'; g.lineWidth = 5; g.stroke(); g.fill(); g.restore(); }; for (const o of others) mark(o.x, o.z, o.a, COLORS[(o.id - 1) % 4], 1); mark(x, z, a, '#fff', 1.25);
}
function drawMap(x, z, a, others) {
  const g = $('map').getContext('2d'), R = 184, k = 2.1; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 368, 368); g.save(); g.beginPath(); g.arc(R, R, R - 3, 0, TAU); g.fillStyle = 'rgba(8,9,11,.5)'; g.fill(); g.clip();
  g.translate(R, R); g.rotate(a + Math.PI); g.save(); g.scale(k, k); g.translate(-x, -z); g.globalAlpha = 0.6; const v = 90, x0 = Math.max(-HALF, x - v), z0 = Math.max(-HALF, z - v), w = Math.min(HALF, x + v) - x0, d = Math.min(HALF, z + v) - z0; if (w > 0 && d > 0) g.drawImage(city, (x0 + HALF) * MS, (z0 + HALF) * MS, w * MS, d * MS, x0, z0, w, d); g.restore();      // берём только кусок под стрелкой
  for (const [sx, sz, c] of SPOTS) { const dx = (sx - x) * k, dz = (sz - z) * k, m = Math.min(1, 162 / Math.hypot(dx, dz)); g.fillStyle = c; g.globalAlpha = m < 1 ? 0.75 : 1; g.beginPath(); g.arc(dx * m, dz * m, m < 1 ? 5 : 9, 0, TAU); g.fill(); } g.globalAlpha = 1;      // приметы: далёкие точки лежат на ободе и показывают направление
  for (const o of others) {                                  // соперники: стрелка по ходу машины, за краем карты — точка на ободе
    let px = (o.x - x) * k, pz = (o.z - z) * k; const f = Math.min(1, 166 / Math.hypot(px, pz)); px *= f; pz *= f; g.fillStyle = COLORS[(o.id - 1) % 4]; g.strokeStyle = 'rgba(8,9,11,.8)'; g.lineWidth = 2; g.save(); g.translate(px, pz); g.beginPath();
    if (f < 1) g.arc(0, 0, 7, 0, TAU); else { g.rotate(Math.PI - o.a); g.moveTo(0, -13); g.lineTo(8, 10); g.lineTo(0, 5); g.lineTo(-8, 10); g.closePath(); } g.fill(); g.stroke(); g.restore();
  }
  g.restore();
  g.setTransform(1, 0, 0, 1, R, R); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -14); g.lineTo(9, 11); g.lineTo(0, 6); g.lineTo(-9, 11); g.closePath(); g.fill(); g.strokeStyle = 'rgba(236,231,220,.35)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, R - 3, 0, TAU); g.stroke();
}

// Тахометр: шкала нарисована заранее, каждый кадр поверх неё ложится только дуга оборотов
const A0 = Math.PI * 0.98, A1 = Math.PI * 1.9, TX = 246, TY = 236, TR = 204, ang = r => A0 + (A1 - A0) * clamp(r / 8000, 0, 1); let dial;
const arc = (g, a, b, w, c, q = TR) => { g.beginPath(); g.arc(TX, TY, q, a, b); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
function buildDial() {
  dial = document.createElement('canvas'); dial.width = 460; dial.height = 340; const g = dial.getContext('2d'); g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6; arc(g, A0, ang(7000), 5, 'rgba(236,231,220,.28)'); arc(g, ang(7000), A1, 5, '#ff5a36');
  g.font = '500 21px Bahnschrift, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= 16; i++) { const a = ang(i * 500), c = Math.cos(a), s = Math.sin(a), big = i % 2 === 0, hot = i >= 14, r1 = TR - (big ? 12 : 5); g.beginPath(); g.moveTo(TX + c * (TR + 6), TY + s * (TR + 6)); g.lineTo(TX + c * r1, TY + s * r1); g.lineWidth = big ? 3 : 2; g.strokeStyle = hot ? '#ff5a36' : 'rgba(236,231,220,.8)'; g.stroke(); if (big && i < 16) { g.fillStyle = hot ? '#ff5a36' : 'rgba(236,231,220,.75)'; g.fillText(i / 2, TX + c * (TR - 34), TY + s * (TR - 34)); } }
}
let tc; function drawTach(rpm, boost) {
  if (!dial) buildDial(); const g = tc ||= $('tach').getContext('2d'); g.clearRect(0, 0, 460, 340); g.drawImage(dial, 0, 0); arc(g, A0, ang(rpm), 11, rpm > 6900 ? '#ff5a36' : '#f5a742', TR - 3); if (boost > 0.02) arc(g, A0, A0 + (ang(5000) - A0) * boost, 3, 'rgba(160,205,255,.85)', TR - 17);
}

// Название района всплывает при въезде; у границы оно не мигает, потому что новый район должен продержаться секунду
const PLACES = { old: 'Старый город', neon: 'Ночной квартал', sea: 'Набережная', pier: 'Пирс', port: 'Порт', air: 'Аэродром', wood: 'Серпантин', arena: 'Автодром' }; let here = 'old', next = null, since = 0;
function nameDistrict(x, z, dt) { const q = zone(x, z); if (q === here) { next = null; return; } if (q !== next) { next = q; since = 0; return; } since += dt; if (since < 1) return; here = q; next = null; const e = $('place'); e.textContent = PLACES[q]; e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }

let shown = 0, tick = 0;
export function updateHud(dt, c, yaw, others = []) {
  const s = score; nameDistrict(c.pos.x, c.pos.z, dt); shown += (s.total - shown) * Math.min(1, dt * 7); if (s.total - shown < 1) shown = s.total; text('total', fmt(shown)); text('best', s.best ? 'Лучшая серия ' + fmt(s.best) : 'Серия без разрыва множит очки');
  $('combo').classList.toggle('on', s.on && s.pts > 20); if (s.on) { text('pts', fmt(s.pts)); text('mult', '×' + s.mult); text('angle', Math.round(Math.abs(c.beta) * 57.3) + '° при ' + Math.round(c.speed * 3.6) + ' км/ч'); $('keep').firstElementChild.style.transform = `scaleX(${clamp(s.grace / GRACE, 0, 1)})`; }
  text('kmh', String(Math.round(c.speed * 3.6))); text('gear', c.rev ? 'R' : c.speed < 0.6 && c.throttle < 0.05 ? 'N' : String(c.gear)); tick++; if (tick & 1) drawTach(c.rpm + (c.rpm > 7150 ? Math.random() * 120 : 0), c.boost); else if (tick % 4 === 0) drawMap(c.pos.x, c.pos.z, yaw, others);
}
export const setFps = v => text('fps', v);
