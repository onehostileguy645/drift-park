// paintshop.js — раздел гаража «Раскраска»: цвет, декали, кисть и файлы скинов. Скин не меняем на месте, а каждый раз
// собираем новый: старые остаются в памяти, и «Отменить» — это просто возврат к прошлому
import { $, store, camera, clamp, ease, V3 } from './core.js';
import { clean, blank, tidySkin, toJSON, room, strokePoints, words, FINISH, FONTS, LIMIT } from './skin.js';
import { DECALS, decalOf, thumb } from './decals.js';
import { shoot, touch, facing, forget, axes, side } from './wrap.js';
import { taskOf, bestOf, locked } from './tasks.js';
import { stretch } from './coupe.js';
import { net } from './net.js';
import { el } from './board.js';

const PI = Math.PI, INKS = [0xf4f2ec, 0xb9bcc0, 0x50565d, 0x0b0c0e, 0xd01f2e, 0xff6a13, 0xf5a742, 0xffd21f, 0x2fae5b, 0x0c4a30, 0x46d7ff, 0x2a6bff, 0x16489a, 0x7a3cff, 0xf0417e, 0xffb3cf, 0x4a2c22], css = v => '#' + v.toString(16).padStart(6, '0');
export const shop = { on: false, skin: tidySkin(store.get('skin')), get color() { return shop.skin.color ?? G.stock(); } };
let G, tab = 'color', sel = -1, tool = 0, ink = 0xf0417e, wide = 0.022, both = 1, slot = 0, past = [], ahead = [], gesture = null, saving = 0, live = null, drag = null, lens = '', sure = ''; const marks = [], pages = {};

// ---------------- правка скина ----------------
const wear = () => { G.car.wear(shop.skin, shop.color); G.wake(); };
function keep() { clearTimeout(saving); saving = setTimeout(() => store.set('skin', blank(shop.skin) ? null : toJSON(shop.skin)), 400); G.wore(); }
// key — название движения: пока тянут один ползунок, в историю ложится одна запись, а не сотня
function set(next, key = null) { if (!key || key !== gesture) { past.push(shop.skin); if (past.length > 150) past.shift(); ahead = []; } gesture = key; shop.skin = next; if (sel >= next.items.length || next.items[sel]?.k) sel = -1; wear(); keep(); refresh(); }
const items = l => ({ ...shop.skin, items: l }), tweak = (o, key) => set(items(shop.skin.items.map((q, i) => i === sel ? { ...q, ...o } : q)), key);
function step(from, to) { if (!from.length || live || drag) return; to.push(shop.skin); shop.skin = from.pop(); gesture = null; sel = -1; wear(); keep(); refresh(); }
const undo = () => step(past, ahead), redo = () => step(ahead, past);
export const recolor = () => { if (shop.skin.color !== null) set({ ...shop.skin, color: null }); else { wear(); G.wore(); } };      // выбран один из семи обычных цветов
const say = (t, bad = false) => { $('s-note').textContent = t; $('s-note').classList.toggle('bad', bad); };

// ---------------- места на кузове и на экране ----------------
const at = V3(), body = V3(); const toWorld = p => at.set(p[0], p[1], p[2] + G.car.tuned.len * stretch(p[2])).applyMatrix4(G.car.body.matrixWorld), toScreen = p => { toWorld(p).project(camera); return [(at.x * 0.5 + 0.5) * innerWidth, (0.5 - at.y * 0.5) * innerHeight]; };
const flip = (p, m) => p && (m < 0 ? [-p[0], p[1], p[2]] : p), fresh = () => { const k = camera.matrixWorld.elements.map(v => v.toFixed(4)).join() + camera.aspect; if (k !== lens) { lens = k; shoot(G.car.group, camera); } };
const spot = (x, y) => { fresh(); return touch(x / innerWidth, y / innerHeight); }, face = (x, y) => { fresh(); return facing(x / innerWidth, y / innerHeight, body.copy(camera.position).applyMatrix4(G.car.body.matrixWorld.clone().invert())); };
// Декаль под точкой кузова: сверху вниз. Вернёт [номер, сторона]: −1 — щёлкнули по отражению на другом боку
function under(P) { const l = shop.skin.items; for (let i = l.length - 1; i >= 0; i--) { const q = l[i]; if (q.k) continue; const { r, t, n, p } = axes(q); for (const m of q.m ? [1, -1] : [1]) { const d = V3(P[0] * m, P[1], P[2]).sub(p); if (Math.abs(d.dot(r)) <= r.lengthSq() && Math.abs(d.dot(t)) <= t.lengthSq() && Math.abs(d.dot(n)) < 0.5) return [i, m]; } } return null; }

// ---------------- декали ----------------
// Поворот, при котором «верх» декали смотрит вдоль u. even — округлить до четверти оборота
const turned = (q, u, even) => { const { r, t } = axes({ ...q, a: 0, w: 1 }), a = Math.atan2(-u.dot(r.normalize()), u.dot(t.normalize())); return even ? Math.round(a / (PI / 2)) * PI / 2 || 0 : a; };
// Перетащили с двери на крышу: «верх» там отсчитывается от другого направления, поэтому поворот пересчитываем, чтобы рисунок на экране не крутанулся
const carry = (q, o) => { const next = { ...q, ...o }; return side(next) === side(q) ? o : { ...o, a: turned(next, axes(q).t, Math.abs(q.a / (PI / 2) - Math.round(q.a / (PI / 2))) < 0.01) }; };
function add(id) {
  if (locked(id)) { const t = taskOf(id), b = bestOf(t); say(`Декаль откроется за задание «${t.name}». ${t.text}${b ? ` Лучшее пока: ${t.show(b)}.` : ''}`); return; }
  const l = shop.skin.items, D = decalOf(id); if (l.length >= LIMIT.items) { say('На одной машине уже 400 рисунков и мазков, больше файл скина не вмещает.', true); return; } if (D.text && l.filter(q => q.t !== undefined).length >= LIMIT.texts) { say(`Надписей может быть не больше ${LIMIT.texts}.`, true); return; }
  Object.assign(to, orb); const [cx, cy] = toScreen([0, 0.72, 0]); let f = null, any = null; const busy = p => l.some(q => !q.k && Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]) < (q.s + D.s) * 0.48);      // на занятое место новую не кладём: она закрыла бы прежнюю
  for (let r = 0; r < 420 && !f; r += 14) for (let a = 0; a < 6.28 && !f; a += 0.7) { const g = face(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.5); any ||= g; if (g && !busy(g.p)) f = g; } f ||= any; if (!f) { say('Поверните машину так, чтобы её было видно.', true); return; }
  const up = V3(0, 1, 0).transformDirection(camera.matrixWorld).transformDirection(G.car.body.matrixWorld.clone().invert());
  sel = l.length; shift = 1; set(items([...l, { d: id, p: f.p, n: f.n, a: turned({ d: id, t: '', f: 0, p: f.p, n: f.n, s: 1 }, up, true), s: D.s, w: 1, c: [...D.c], m: Math.abs(f.p[0]) > 0.3 ? 1 : 0, ...(D.text && { t: 'DRIFT', f: 0 }) }])); say(D.text ? 'Напишите свой текст в поле слева.' : 'Тяните декаль по машине. Уголок рамки меняет размер и поворот.');
}
let shift = 1;                                               // какую из двух половинок декали держим: 1 — саму, −1 — отражение
const order = d => { const l = [...shop.skin.items], j = clamp(sel + d, 0, l.length - 1), [q] = l.splice(sel, 1); if (j === sel) return; l.splice(j, 0, q); sel = j; set(items(l)); };
const remove = () => { if (sel < 0) return; const l = shop.skin.items.filter((_, i) => i !== sel); sel = -1; set(items(l)); };
const copy = () => { const l = shop.skin.items, q = l[sel]; if (!q || l.length >= LIMIT.items) return; const { t } = axes(q); set(items([...l, { ...q, p: [q.p[0], q.p[1] - t.y * 0.7, q.p[2] - 0.12] }])); sel = l.length; refresh(); };
function frame() {                                           // рамка вокруг выбранной декали и ручка на её углу
  const q = shop.skin.items[sel], box = $('s-frame'), ok = shop.on && tab === 'decals' && q && !q.k; box.hidden = !ok; if (!ok) return; const { p, r, t } = axes(q), c = (a, b) => toScreen(flip(V3().copy(p).addScaledVector(r, a).addScaledVector(t, b).toArray(), shift)), l = [c(-1, 1), c(1, 1), c(1, -1), c(-1, -1)];
  $('s-poly').setAttribute('points', l.map(v => v.map(x => x.toFixed(1)).join()).join(' ')); const [x, y] = l[1]; $('s-grip').style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
}
// Мышь в плоскости декали: расстояние и угол от её середины
function polar(x, y, q) {
  const inv = G.car.body.matrixWorld.clone().invert(), o = V3().copy(camera.position).applyMatrix4(inv), e = V3(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, 0.5).unproject(camera).applyMatrix4(inv).sub(o); if (shift < 0) { o.x *= -1; e.x *= -1; } const { p, r, t, n } = axes({ ...q, a: 0, w: 1 }); p.z += G.car.tuned.len * stretch(p.z);
  const k = p.clone().sub(o).dot(n) / e.dot(n), h = o.addScaledVector(e, k).sub(p), u = h.dot(r.normalize()), v = h.dot(t.normalize()); return { l: Math.hypot(u, v), a: Math.atan2(v, u) };
}

// ---------------- кисть ----------------
// Пока ведут мазок, на лист добавляем только новый кусок. Точки берём через каждые несколько пикселей; там, где под мышью нет краски, кисть отрывается
function begin(x, y) { const P = spot(x, y); if (!P) return false; if (room(shop.skin.items) >= 1 || shop.skin.items.length >= LIMIT.items) { say('Краска кончилась: файл скина больше не вмещает. Сотрите лишнее или начните новый скин.', true); return true; } live = { q: { b: tool, c: ink, r: wide, m: both }, l: [P], x, y, last: P }; dab([P]); return true; }
function dab(l) { const k = strokePoints(l, 0.0004); if (k.length) G.car.paint({ ...live.q, k }, shop.color); G.wake(); }
function move(x, y) {
  const n = Math.max(1, Math.ceil(Math.hypot(x - live.x, y - live.y) / 5)), l = live.last ? [live.last] : [], was = l.length; for (let i = 1; i <= n; i++) { const P = spot(live.x + (x - live.x) * i / n, live.y + (y - live.y) * i / n), p = live.last; if (p && P && Math.hypot(P[0] - p[0], P[1] - p[1], P[2] - p[2]) > Math.max(0.07, wide * 2.5)) { l.push(null); live.l.push(null); } l.push(P); live.l.push(P); live.last = P; }
  live.x = x; live.y = y; if (l.length > was) dab(l);
}
function finish() { const k = strokePoints(live.l), q = { ...live.q, k }; live = null; if (!k.length) return; past.push(shop.skin); ahead = []; gesture = null; shop.skin = items([...shop.skin.items, q]); keep(); refresh(); }

// ---------------- мышь и клавиши ----------------
export const orb = { a: 1.25, e: 0.17, d: 6.3, y: 0.56, z: 0 }; const to = { ...orb }, LOOKS = { left: [PI / 2, 0.12], right: [-PI / 2, 0.12], front: [0, 0.2], rear: [PI, 0.2], top: [PI, 1.32] };
const aim = (a, e) => { const t = to.a + Math.atan2(Math.sin(a - to.a), Math.cos(a - to.a)); Object.assign(to, { a: t, e, d: e > 1 ? 7 : 6, y: 0.56, z: 0 }); G.wake(); };
function mouse() {
  const g = $('garage'); let turn = null; const mine = e => shop.on && e.target === g;
  g.addEventListener('pointerdown', e => {
    if (!mine(e)) return; g.setPointerCapture(e.pointerId); document.activeElement?.blur(); const [x, y] = [e.clientX, e.clientY]; if (e.button === 0) {
      if (tab === 'brush') { Object.assign(to, orb); if (begin(x, y)) return; }
      if (tab === 'decals') { const P = spot(x, y), u = P && under(P); if (u) { Object.assign(to, orb); [sel, shift] = u; const c = toScreen(flip(shop.skin.items[sel].p, shift)); drag = { dx: x - c[0], dy: y - c[1], x, y }; refresh(); return; } if (sel >= 0) { sel = -1; refresh(); } }
    } turn = [x, y];
  });
  g.addEventListener('pointermove', e => {
    if (!shop.on) return; const [x, y] = [e.clientX, e.clientY]; if (live) { for (const c of e.getCoalescedEvents?.() || [e]) move(c.clientX, c.clientY); cursor(x, y); return; }
    if (drag) { if (!drag.go && Math.hypot(x - drag.x, y - drag.y) < 4) return; drag.go = true; const f = face(x - drag.dx, y - drag.dy); if (f) tweak(carry(shop.skin.items[sel], { p: flip(f.p, shift), n: flip(f.n, shift) }), 'drag'); return; }
    if (turn) { to.a -= (x - turn[0]) * 0.007; to.e = clamp(to.e + (y - turn[1]) * 0.005, -0.06, 1.42); turn = [x, y]; G.wake(); $('s-brush').hidden = true; return; } if (mine(e)) cursor(x, y); else $('s-brush').hidden = true;
  });
  const up = () => { turn = null; if (live) finish(); if (drag) { drag = null; gesture = null; } }; g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up); g.addEventListener('contextmenu', e => e.preventDefault()); g.addEventListener('pointerleave', () => { $('s-brush').hidden = true; });
  g.addEventListener('wheel', e => {                         // колесо приближает к тому месту, на которое показывает мышь
    if (!mine(e)) return; const d = clamp(to.d * Math.exp(e.deltaY * 0.001), 1.9, 8.5), k = 1 - d / to.d, P = k > 0 ? spot(e.clientX, e.clientY) : null; to.d = d; if (P) { to.z += (P[2] - to.z) * Math.min(1, k * 1.6); to.y += (P[1] - to.y) * Math.min(1, k * 1.6); } else if (k < 0) { const j = Math.min(1, -k * 1.2); to.z -= to.z * j; to.y += (0.56 - to.y) * j; } G.wake();
  }, { passive: true });
  let grip = null; const s = $('s-grip'); s.addEventListener('pointerdown', e => { e.stopPropagation(); s.setPointerCapture(e.pointerId); const q = shop.skin.items[sel]; Object.assign(to, orb); grip = { q, f: polar(e.clientX, e.clientY, q) }; });
  s.addEventListener('pointermove', e => { if (!grip) return; const { q, f } = grip, p = polar(e.clientX, e.clientY, q); let a = q.a + p.a - f.a; a = Math.atan2(Math.sin(a), Math.cos(a)); const near = Math.round(a / (PI / 2)) * PI / 2; if (e.shiftKey) a = Math.round(a / (PI / 12)) * PI / 12; else if (Math.abs(a - near) < 0.05) a = near; tweak({ a, s: clamp(q.s * p.l / Math.max(f.l, 0.01), 0.03, 2) }, 'grip'); });
  for (const n of ['pointerup', 'pointercancel']) s.addEventListener(n, () => { grip = null; gesture = null; });
  addEventListener('keydown', e => {
    if (!shop.on || $('garage').hidden) return; const text = document.activeElement?.matches?.('input:not([type=range]):not([type=color])'); if (text) return; const c = e.code;
    if ((e.ctrlKey || e.metaKey) && (c === 'KeyZ' || c === 'KeyY')) { e.preventDefault(); if (c === 'KeyY' || e.shiftKey) redo(); else undo(); } else if (c === 'Delete' || c === 'Backspace') { if (tab === 'decals') remove(); } else if (c === 'BracketLeft' || c === 'BracketRight') { wide = clamp(wide * (c === 'BracketLeft' ? 0.85 : 1.18), 0.003, 0.12); refresh(); }
  });
}
// Кружок кисти: такого размера, каким выйдет след на кузове
function cursor(x, y) { const b = $('s-brush'), P = tab === 'brush' && spot(x, y); b.hidden = !P; $('garage').style.cursor = P ? 'none' : tab === 'decals' && spot(x, y) ? 'move' : ''; if (!P) return; const d = 2 * wide / (toWorld(P).distanceTo(camera.position) * 2 * Math.tan(camera.fov * PI / 360)) * innerHeight; b.style.width = b.style.height = Math.max(4, d) + 'px'; b.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`; b.style.background = tool === 2 ? 'none' : css(ink) + '55'; }
// Камера раздела: угол вокруг машины, высота, расстояние и точка, к которой приблизились. Отдаёт глаз и цель, сцену двигает game.js
export function lookAt(dt, p, yaw, eye, target, blocked) {
  const j = ease(live || drag ? 40 : 7, dt); for (const k in orb) orb[k] += (to[k] - orb[k]) * j; orb.live = Math.abs(to.a - orb.a) + Math.abs(to.d - orb.d) + Math.abs(to.e - orb.e) + Math.abs(to.z - orb.z) > 0.004; const a = yaw + orb.a, cx = p.x + Math.sin(yaw) * orb.z, cz = p.z + Math.cos(yaw) * orb.z, s = innerWidth > 900 ? orb.d * 0.2 : 0; let d = orb.d; while (d > 2 && blocked(cx + Math.sin(a) * d * Math.cos(orb.e), cz + Math.cos(a) * d * Math.cos(orb.e))) d -= 0.1;
  eye.set(cx + Math.sin(a) * d * Math.cos(orb.e), Math.max(p.y + 0.22, p.y + orb.y + d * Math.sin(orb.e)), cz + Math.cos(a) * d * Math.cos(orb.e)); target.set(cx - Math.cos(a) * s, p.y + orb.y, cz + Math.sin(a) * s); return a;
}

// ---------------- панель ----------------
const button = (text, fn, cls = '') => { const b = el('button', cls, text); b.addEventListener('click', fn); return b; }, row = (page, name, node, mark, extra = '') => { const r = el('div', 'row wide ' + extra); r.append(el('label', '', name), node); pages[page].append(r); marks.push(() => mark?.(r)); return r; };
const seg = (names, get, put) => { const s = el('div', 'seg'); s.setAttribute('role', 'group'); names.forEach((n, i) => s.append(button(n, () => put(i)))); s.mark = () => [...s.children].forEach((b, i) => b.setAttribute('aria-pressed', i === get())); return s; };
function inks(get, put) {                                    // палитра и своя краска: радужная кнопка открывает выбор любого цвета
  const box = el('div', 'inks'), own = Object.assign(el('input'), { type: 'color' }); for (const v of INKS) { const b = button('', () => { put(v); gesture = null; }); b.style.background = css(v); b.setAttribute('aria-label', 'Цвет ' + css(v)); box.append(b); } own.title = 'Любой цвет'; own.setAttribute('aria-label', 'Любой цвет'); own.addEventListener('input', () => put(parseInt(own.value.slice(1), 16), 'ink')); own.addEventListener('change', () => { gesture = null; }); box.append(own);
  box.mark = () => { const c = get(); INKS.forEach((v, i) => box.children[i].setAttribute('aria-pressed', v === c)); own.setAttribute('aria-pressed', c !== null && !INKS.includes(c)); if (c !== null) own.value = css(c); }; return box;
}
function slider(page, name, [min, max, stepBy], get, put, show, mark) {
  const r = el('div', 'row'), i = Object.assign(el('input'), { type: 'range', min, max, step: stepBy }), o = el('output'); i.setAttribute('aria-label', name); r.append(el('label', '', name), i, o); i.addEventListener('input', () => { put(+i.value); }); i.addEventListener('change', () => { gesture = null; }); pages[page].append(r); marks.push(() => { mark?.(r); const v = get(); if (v === undefined) return; i.value = v; o.textContent = show(v); }); return r;
}
const TABS = { color: 'Цвет', decals: 'Декали', brush: 'Кисть', files: 'Скины' }, HELP = { color: 'Тяните мышью, чтобы повернуть машину. Колесо — ближе и дальше.', decals: 'Щёлкните по декали, чтобы выбрать её, и тяните по кузову. Уголок рамки меняет размер и поворот, Delete удаляет.', brush: 'Левая кнопка рисует, правая поворачивает машину, колесо приближает. Ctrl+Z отменяет, [ и ] меняют толщину.', files: 'Скин — это файл. Отправьте его другу, пусть положит в такую же папку: он появится в этом списке.' };
function open(t) { tab = t; sel = -1; sure = ''; say(''); if (t === 'files') library(); refresh(); }
function refresh() {
  for (const k in TABS) { pages[k].hidden = k !== tab; pages[k].tab.setAttribute('aria-pressed', k === tab); } $('s-help').textContent = HELP[tab]; $('s-undo').disabled = !past.length; $('s-redo').disabled = !ahead.length; for (const f of marks) f(); frame(); $('s-brush').hidden = true;
  if (tab === 'brush') { const r = room(shop.skin.items); if (r > 0.02) say(`Краски осталось ${Math.max(0, Math.round((1 - r) * 100))} %`); else say(''); }
}
function buildPages() {
  for (const k in TABS) { pages[k] = el('div', 'page'); pages[k].tab = button(TABS[k], () => open(k)); $('s-tabs').append(pages[k].tab); $('s-pages').append(pages[k]); } const S = () => shop.skin, Q = () => shop.skin.items[sel], hide = f => r => { r.hidden = f(); };
  // цвет
  const c1 = inks(() => S().color, (v, k) => set({ ...S(), color: v }, k)), fin = seg(FINISH.map(f => f[0]), () => S().finish, i => set({ ...S(), finish: i })), c2 = inks(() => S().shade, (v, k) => set({ ...S(), shade: v }, k)), roof = seg(['Карбон', 'В цвет кузова'], () => S().roof, i => set({ ...S(), roof: i }));
  row('color', 'Кузов', c1, c1.mark); row('color', 'Отделка', fin, fin.mark, 'tall'); row('color', 'Второй цвет', c2, r => { r.hidden = S().finish !== 4; c2.mark(); }); row('color', 'Крыша', roof, roof.mark);
  // декали
  const grid = el('div', 'grid'); for (const d of DECALS) { const b = button('', () => add(d.id)); b.title = d.name; b.setAttribute('aria-label', d.name); b.append(thumb(d.id, 96)); grid.append(b); marks.push(() => { const l = locked(d.id); if (b.classList.contains('locked') !== l) { b.classList.toggle('locked', l); b.title = l ? `${d.name}: ${taskOf(d.id).text}` : d.name; } }); } pages.decals.append(grid);
  const none = () => !Q() || !!Q().k, text = Object.assign(el('input', 'field'), { maxLength: LIMIT.text, spellcheck: false, autocomplete: 'off' }); text.setAttribute('aria-label', 'Текст надписи'); text.addEventListener('input', () => { const t = words(text.value); if (t) tweak({ t }, 'text'); }); text.addEventListener('blur', () => { gesture = null; }); text.addEventListener('keydown', e => { if (e.key === 'Enter') text.blur(); });
  row('decals', 'Текст', text, r => { r.hidden = none() || Q().t === undefined; if (!r.hidden && document.activeElement !== text) text.value = Q().t; }); const font = seg(FONTS, () => Q()?.f, i => tweak({ f: i })); row('decals', 'Шрифт', font, r => { r.hidden = none() || Q().t === undefined; font.mark(); });
  const pair = el('div', 'pair'), chips = [0, 1].map(i => { const b = button(i ? 'Второй' : 'Первый', () => { slot = i; refresh(); }); pair.append(b); return b; }), c3 = inks(() => Q()?.c?.[slot] ?? null, (v, k) => tweak({ c: Q().c.map((c, i) => i === slot ? v : c) }, k)), tint = el('div'); tint.append(pair, c3); row('decals', 'Цвет', tint, r => { r.hidden = none(); if (r.hidden) return; chips.forEach((b, i) => { b.setAttribute('aria-pressed', i === slot); b.style.setProperty('--c', css(Q().c[i])); }); c3.mark(); });
  const cm = v => (v * 100).toFixed(0) + ' см', off = hide(none); slider('decals', 'Размер', [0.03, 2, 0.01], () => Q()?.s, s => tweak({ s }, 'size'), cm, off); slider('decals', 'Ширина', [-1.6, 1.6, 0.02], () => Q()?.w && Math.log(Q().w), v => tweak({ w: Math.exp(v) }, 'wide'), v => Math.round(Math.exp(v) * 100) + ' %', off); slider('decals', 'Поворот', [-180, 180, 1], () => Q()?.a !== undefined ? Q().a * 180 / PI : undefined, v => tweak({ a: v * PI / 180 }, 'turn'), v => Math.round(v) + '°', off);
  const acts = el('div', 'tools'), pairOn = button('С двух сторон', () => tweak({ m: Q().m ? 0 : 1 })); acts.append(pairOn, button('Копия', copy), button('Выше', () => order(1)), button('Ниже', () => order(-1)), button('Удалить', remove)); pages.decals.append(acts); marks.push(() => { pages.decals.classList.toggle('picked', !(acts.hidden = none())); if (!acts.hidden) pairOn.setAttribute('aria-pressed', !!Q().m); });
  // кисть
  const kind = seg(['Кисть', 'Распылитель', 'Ластик'], () => tool, i => { tool = i; refresh(); }), c4 = inks(() => ink, v => { ink = v; if (tool === 2) tool = 0; refresh(); }), two = seg(['Одна', 'Обе сразу'], () => both, i => { both = i; refresh(); });
  row('brush', 'Чем', kind, kind.mark); row('brush', 'Цвет', c4, c4.mark); slider('brush', 'Толщина', [-5.8, -2.1, 0.02], () => Math.log(wide), v => { wide = Math.exp(v); refresh(); }, v => (Math.exp(v) * 200).toFixed(1).replace('.', ',') + ' см'); row('brush', 'Стороны', two, two.mark);
  const wipe = el('div', 'tools'); wipe.append(button('Стереть всё нарисованное', () => { if (shop.skin.items.some(q => q.k)) set(items(shop.skin.items.filter(q => !q.k))); })); pages.brush.append(wipe);
  // файлы
  const save = el('div', 'addr'), name = Object.assign(el('input', 'field'), { id: 's-name', maxLength: 40, placeholder: 'Название скина', spellcheck: false, autocomplete: 'off' }), ok = button('Сохранить', saveFile, 'main'); name.setAttribute('aria-label', 'Название скина'); name.value = store.get('skinName', ''); name.addEventListener('input', () => { sure = ''; ok.textContent = 'Сохранить'; }); name.addEventListener('keydown', e => { if (e.key === 'Enter') saveFile(); }); save.append(name, ok); pages.files.append(save); pages.files.ok = ok;
  const list = el('div'); list.id = 's-list'; pages.files.append(list); const more = el('div', 'tools'), file = Object.assign(el('input'), { type: 'file', accept: '.json,application/json', hidden: true }); file.addEventListener('change', async () => { const f = file.files[0]; file.value = ''; if (f) { if (f.size > LIMIT.bytes * 2) say('Этот файл слишком большой для скина.', true); else take(await f.text(), f.name.replace(/\.json$/i, '')); } });
  const folder = button('Открыть папку', () => fetch('skins?show', { method: 'POST' })); folder.hidden = !net.ok; more.append(folder, button('Загрузить файл…', () => file.click()), button('Чистая машина', () => { set(clean()); say('Машина снова чистая. Передумали — нажмите «Отменить».'); }), file); pages.files.append(more);
}

// ---------------- файлы скинов ----------------
function pack(name) { return JSON.stringify({ game: 'Drift Park', kind: 'skin', v: 1, name, ...toJSON({ ...shop.skin, color: shop.color }), pic: G.portrait() }); }
async function saveFile() {
  const name = words($('s-name').value) || 'Мой скин', ok = pages.files.ok; $('s-name').value = name; const body = pack(name);
  if (!net.ok) { const a = Object.assign(el('a'), { href: URL.createObjectURL(new Blob([body], { type: 'application/json' })), download: name + '.json' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); say('Скин сохранён в папку загрузок браузера.'); return; }
  try { const r = await fetch(`skins?name=${encodeURIComponent(name)}${sure === name ? '&over' : ''}`, { method: 'POST', body }), d = await r.json(); if (d.exists) { sure = name; ok.textContent = 'Заменить?'; say(`Скин «${name}» уже есть. Нажмите ещё раз, чтобы заменить его, или измените название.`); return; } if (!d.ok) throw new Error(d.text || r.status); sure = ''; ok.textContent = 'Сохранить'; store.set('skinName', name); say(`Сохранено: «${d.name}» в папке ${d.folder}.`); library(); } catch (e) { say('Не удалось сохранить файл: ' + e.message, true); }
}
function take(text, name) { let o; try { o = JSON.parse(text); } catch { /* ниже скажем, что это не скин */ } if (!o || o.kind !== 'skin') { say('Это не файл скина Drift Park.', true); return; } sel = -1; set(tidySkin(o)); $('s-name').value = words(o.name) || name; store.set('skinName', $('s-name').value); say(`Надет скин «${$('s-name').value}».`); }
async function library() {
  const box = $('s-list'); if (!net.ok) { box.replaceChildren(); return; } let l = []; try { l = await (await fetch('skins')).json(); } catch { /* папки ещё нет */ }
  box.replaceChildren(...l.map(s => {
    const r = el('div', 'skin'), b = button('', async () => { try { take(await (await fetch('skins?name=' + encodeURIComponent(s.name))).text(), s.name); } catch (e) { say('Не удалось открыть файл: ' + e.message, true); } }), t = el('div'); if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s.pic)) b.append(Object.assign(new Image(), { src: s.pic, alt: '' })); t.append(el('b', '', s.name), el('span', '', new Date(s.time).toLocaleDateString('ru', { day: 'numeric', month: 'long' }))); b.append(t);
    const del = button('Удалить', async () => { if (del.textContent === 'Удалить') { del.textContent = 'В корзину?'; setTimeout(() => { del.textContent = 'Удалить'; }, 3500); return; } await fetch('skins?drop=' + encodeURIComponent(s.name), { method: 'POST' }); library(); }, 'link'); del.setAttribute('aria-label', 'Удалить скин ' + s.name); r.append(b, del); return r;
  })); if (!l.length) box.append(el('p', 'note', 'Здесь появятся сохранённые скины.'));
}

// ---------------- вход и выход ----------------
export function setShop(on) { shop.on = on; $('tuning').hidden = on; $('skin').hidden = !on; $('stats').hidden = on; $('s-side').hidden = !on; for (const b of $('g-mode').children) b.setAttribute('aria-pressed', (b.dataset.v === 'skin') === on); $('garage').style.cursor = ''; if (on) { sel = -1; Object.assign(orb, { a: 0.7, e: 0.3, d: 7.4, y: 0.56, z: 0 }); aim(1.25, 0.17); refresh(); say(tab === 'files' ? '' : $('s-note').textContent); if (tab === 'files') library(); } else leave(); G.wake(); }
export const leave = () => { $('s-frame').hidden = $('s-brush').hidden = true; lens = ''; forget(); };
export const moved = () => { if (shop.on) frame(); };        // камера повернулась: рамка едет вместе с декалью
export const escape = () => { if (shop.on && sel >= 0) { sel = -1; refresh(); return true; } return false; };
// game — что нужно от игры: car, stock() — обычный цвет, wake, wore — раскраска поменялась, portrait — картинка машины для списка скинов
export function buildShop(game) {
  G = game; buildPages(); mouse(); $('s-undo').addEventListener('click', undo); $('s-redo').addEventListener('click', redo); $('g-mode').addEventListener('click', e => { const b = e.target.closest('button'); if (b && (b.dataset.v === 'skin') !== shop.on) setShop(!shop.on); }); for (const b of $('s-looks').children) b.addEventListener('click', () => aim(...LOOKS[b.dataset.v])); wear();
}
