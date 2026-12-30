// online.js — общий мир глазами игры: кто в нём, где они, какой идёт заезд и сколько у кого очков.
// Своя машина целиком считается здесь и рассылается остальным, чужие приходят по сети. Очки каждый считает себе сам, мир их только сводит
import { store, opt } from './core.js';
import { net, clock } from './net.js';
import { createRemote, packPose, readPose } from './remote.js';
import { createThings } from './things.js';
import { createRival, spread } from './rivals.js';
import { garage } from './garage.js';
import { shop } from './paintshop.js';
import { blank, squeeze, unsqueeze } from './skin.js';
import { warmWrap } from './wrap.js';
import { tidy } from './tuning.js';
import { signals } from './light.js';
import { score, bank, resetScore } from './hud.js';
import { beep } from './audio.js';
import { hear, clearChat } from './chat.js';
import { drawBoard, drawTable, drawCount, nextIn, clockText, clearBoard, feed } from './board.js';

export const online = { on: false, host: false, id: 0, port: 0, world: null, race: null, players: new Map(), worlds: new Map(), wait: false, back: null };
const later = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;
export const WHY = {
  full: () => 'В этом мире уже четыре игрока.', kick: () => 'Хозяин мира закрыл вам вход.', address: () => 'Такого адреса нет. Нужны четыре числа через точку, например 26.10.20.30.',
  version: d => !d.mine || !d.version || d.mine === d.version ? 'Файлы игры у вас и у хозяина мира разные. Поставьте обоим игру с одного сайта.' : later(d.version, d.mine) ? `У хозяина мира версия ${d.version}, а у вас ${d.mine}. Обновите игру: кнопка есть на начальном экране.` : `У вас версия ${d.mine}, а у хозяина мира старая, ${d.version}. Обновить игру нужно ему.`,
  nobody: () => 'По этому адресу мира нет. Проверьте адрес и что мир ещё открыт.', silent: () => 'Ответа нет. Проверьте, что вы оба в одной сети Radmin VPN, а хозяин нажал «Разрешить», когда Windows спросила про доступ к сети.',
  busy: () => 'Порты 28360–28363 заняты. Закройте лишние копии игры и попробуйте снова.', open: d => 'Не удалось открыть мир: ' + d.text,
  lost: () => 'Связь с миром потеряна.', closed: () => 'Хозяин закрыл мир.', again: () => 'Вы вошли в этот мир с другого окна.',
};
const why = (d, end) => d?.why === 'kick' && end ? 'Хозяин убрал вас из мира.' : (WHY[d?.why] || WHY.lost)(d);
let G, things = null, solo = null, mine = { total: 0, best: 0 }, sentAt = 0, pops = 0, pop = 0, boardAt = 0, closed = false, addr = null, lookT = 0, skinT = 0, sent = '', warm = false; const seats = [];
export const myName = () => { let n = store.get('name', ''); if (!n) store.set('name', n = 'Гонщик ' + (10 + Math.floor(Math.random() * 90))); return n; };
const uid = () => { let u = store.get('uid', ''); if (!u) { u = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('uid', u); } return u; };
const look = () => ({ paint: opt.paint, tune: garage.tune }), who = () => ({ name: myName(), uid: uid(), look: look() });

// ---------------- игроки ----------------
function add(p) {
  if (p.id === online.id || online.players.has(p.id)) return; let k = seats.findIndex(s => !s.busy); if (k < 0) { k = seats.length; seats.push({ remote: createRemote(G.phys), view: createRival(G.fx, k + 1) }); } const s = seats[k]; s.busy = true; s.remote.on(); s.remote.solid(online.world.hit);
  const P = { id: p.id, name: String(p.name).slice(0, 16), total: +p.total || 0, best: +p.best || 0, seat: s, remote: s.remote, view: s.view, look: null, skin: null, film: 0 }; online.players.set(p.id, P); dress(P, p.look); G.fx.crowd(online.players.size);
}
function dress(P, l) { P.look = { paint: Math.abs(l?.paint | 0), tune: tidy(l?.tune) }; P.remote.tune(P.look.tune); P.view.look(P.look, P.remote.c.T); P.view.paint(P.look, P.skin); }
function remove(P) { P.view.clear(); P.remote.off(); P.seat.busy = false; online.players.delete(P.id); G.fx.crowd(online.players.size); }
// Раскраска идёт отдельным письмом: она большая и меняется реже всего остального. film — номер письма: если следом пришло новое, старое не надеваем
async function wearSkin(P, t) { const n = ++P.film; let s = null; if (t) try { s = await unsqueeze(t); } catch { /* письмо испорчено — остаётся обычная краска */ } if (P.film !== n || online.players.get(P.id) !== P) return; P.skin = s; P.view.paint(P.look, s); }
async function sendSkin() { if (!online.on) return; let t = ''; if (!blank(shop.skin)) try { t = await squeeze(shop.skin); } catch { feed('Раскраска слишком большая: другие увидят обычную краску'); } if (online.on && t !== sent) { sent = t; net.say('skin', { skin: t }); } }
const everyone = () => [{ id: online.id, name: online.name, total: score.total, best: score.round, live: score.pts, mult: score.mult, me: true }, ...[...online.players.values()].map(P => ({ id: P.id, name: P.name, total: P.total, best: P.best, live: P.remote.state?.pts || 0, mult: P.remote.state?.mult || 1, me: false }))].sort((a, b) => b.total - a.total || a.id - b.id);

// ---------------- заезд ----------------
function begin() {                                           // новый заезд: очки с нуля, предметы по местам, машины на старт
  things.start(online.id, online.race.n); resetScore(); mine = { total: 0, best: 0 }; closed = false; for (const P of online.players.values()) P.total = P.best = 0; drawTable(null); G.spawn(online.id - 1);
}
export const locked = t => online.race?.state === 'run' && t < online.race.t0, playing = t => online.race?.state === 'wait' || online.race?.state === 'run' && t >= online.race.t0 && !closed;

// ---------------- что приходит из мира ----------------
const on = {
  welcome(d) {
    const again = online.on && online.key === d.key && online.race.n === d.race.n; for (const P of [...online.players.values()]) remove(P); clock.set(d.now); if (!online.on) solo = { total: score.total, time: opt.time, rain: opt.rain };
    Object.assign(online, { on: true, wait: false, back: null, id: d.id, key: d.key, host: d.host, port: d.port, world: d.world, race: d.race, name: d.players.find(p => p.id === d.id)?.name || myName() }); things ||= createThings(G.phys, net.say, net.cast); things.start(d.id, d.race.n); G.phys.watch = things.step;
    for (const p of d.players) add(p); for (const r of d.things) things.settle(r); if (addr) store.set('friends', [addr.host, ...store.get('friends', []).filter(a => a !== addr.host)].slice(0, 6));
    sent = ''; sendSkin(); if (again) { feed('Снова в мире'); return; } resetScore(); score.total = +d.total || 0; score.round = +d.best || 0; mine = { total: score.total, best: score.round }; closed = false; clearBoard(); if (!warm) { warm = true; warmWrap(); } G.enter(online.id - 1);
  },
  join(p) { add(p); feed(`${p.name} теперь в мире`); G.changed(); },
  leave({ id, why: w }) { const P = online.players.get(id); if (!P) return; things.left(id, 1, clock.now()); feed(w === 'kick' ? `Хозяин убрал из мира: ${P.name}` : w === 'lost' ? `${P.name}: связь потеряна` : `${P.name} покидает мир`); remove(P); G.changed(); },
  look({ id, look: l }) { const P = online.players.get(id); if (P) dress(P, l); },
  skin({ id, skin }) { const P = online.players.get(id); if (P && typeof skin === 'string') wearSkin(P, skin); },
  chat({ id, text }) { const P = online.players.get(id), me = id === online.id; if (typeof text === 'string' && (P || me)) hear(id, me ? online.name : P.name, text.slice(0, 200), me); },
  score({ id, total, best }) { const P = online.players.get(id); if (P) { P.total = +total || 0; P.best = +best || 0; } },
  race(r) { const fresh = r.state === 'run' && r.n !== online.race.n; online.race = r; if (fresh) begin(); else drawTable(null); },
  table({ race, rows }) { online.race = race; closed = true; online.next = clock.now() + 12000; drawTable(rows.map(r => ({ id: r.id, name: String(r.name), total: +r.total || 0, best: +r.best || 0 })), online.id, race.n); },
  world(w) { online.world = w; for (const P of online.players.values()) P.remote.solid(w.hit); G.weather(); G.changed(); },
  thing(r) { things.settle(r); },
  pkt({ from, body }) { if (!body.length) return; if (body[0] === 0) { clock.pong(body); return; } if (!online.on) return; if (body[0] === 2) { things.read(from, body, clock.now()); return; } const P = online.players.get(from), s = body[0] === 1 ? readPose(body) : null; if (P && s) P.remote.take(s, clock.now()); },
  found(w) { online.worlds.set(w.id, { ...w, seen: performance.now() }); G.changed(); },
  no(d) { if (online.back) { if (['nobody', 'silent'].includes(d.why)) retry(); else quit(why(d)); return; } online.wait = false; G.refused(why(d)); },
  end(d) { if (!online.on) { online.wait = false; G.refused(why(d, true)); return; } if (d.why === 'lost' && addr) { online.back = { n: 0 }; for (const P of online.players.values()) P.view.clear(); feed('Связь потеряна, возвращаюсь…'); retry(); } else quit(why(d, true)); },
};
// Связь оборвалась: пробуем вернуться сами, пять раз с перерывом. Очки мир для нас сберёг
function retry() { const b = online.back; if (++b.n > 5) { quit(WHY.lost()); return; } b.t = setTimeout(() => { if (online.back === b) net.send('join', { ...addr, me: who() }); }, b.n > 1 ? 2000 : 400); }
function quit(text = '') {
  clearTimeout(online.back?.t); net.send('leave'); addr = null; if (!online.on) { online.wait = false; return; } for (const P of [...online.players.values()]) remove(P); Object.assign(online, { on: false, host: false, back: null, wait: false, world: null, race: null }); G.phys.watch = null; G.phys.restore(); signals.at = null; clearBoard(); clearChat();
  resetScore(); score.total = solo.total; opt.time = solo.time; opt.rain = solo.rain; G.quit(text);
}

export function buildOnline(game) { G = game; net.on((type, d) => { if (Object.hasOwn(on, type) && d) on[type](d); }); }
Object.assign(online, {
  create(world) { online.wait = true; addr = null; net.send('host', { me: who(), world }); },
  join(host, port) { online.wait = true; addr = { host, port }; net.send('join', { ...addr, me: who() }); },
  leave: () => quit(), cancel() { if (!online.on) { online.wait = false; addr = null; net.send('leave'); } },
  seek(yes) { online.worlds.clear(); net.send('seek', yes ? store.get('friends', []) : null); },
  rules(change) { net.say('world', change); }, restart() { net.say('start'); }, kick(id) { net.say('kick', { id }); },
  dressed() { if (!online.on) return; clearTimeout(lookT); lookT = setTimeout(() => { if (online.on) net.say('look', look()); }, 300); },      // тюнинг или краска поменялись: остальные увидят через треть секунды
  painted() { if (!online.on) return; clearTimeout(skinT); skinT = setTimeout(sendSkin, 1200); },      // пока водят кистью, не шлём: остальным нужен готовый рисунок
  chat(text) { if (online.on) net.say('chat', { text }); },
  popped(k) { pops++; pop = k; },

  // ---- рассылка: работает и когда окно свёрнуто или открыт фоторежим. t — часы мира, moved — физика только что шагнула ----
  tick(dt, t, mode) {
    clock.tick(dt); if (online.back || G.phys.still) return; const c = G.phys.car, busy = c.speed > 0.05 || Math.abs(c.body.angularVelocity.y) > 0.02 || c.throttle > 0.05, gap = mode === 'photo' ? 500 : busy ? 29 : 190;
    if (t - sentAt >= gap || t < sentAt - 1000 || c.jolt && t - sentAt > 7 || online.jump !== c.jumps) { sentAt = t; c.jolt = false; online.jump = c.jumps; net.cast(packPose(mode === 'photo' ? t : t - G.phys.acc * 1000, c, { mode, pops, pop, pts: score.pts, mult: score.mult, ping: clock.rtt })); }
    if (mode !== 'photo') things.tick(t); const r = online.race; if (r.state === 'run' && r.t1 && t >= r.t1 && !closed) { bank(); closed = true; drawCount(''); feed('Время вышло'); }
    if (score.total !== mine.total || score.round !== mine.best) { mine = { total: score.total, best: score.round }; net.say('score', { n: r.n, ...mine }); }
  },
  // ---- кадр: чужие машины, отсчёт, таблица ----
  frame(dt, t) {
    signals.at = t / 1000; if (!online.back) for (const P of online.players.values()) { P.remote.show(P.shownAt = t); P.view.frame(dt, P.remote, P, P.look.tune.width); } spread([...online.players.values()].map(P => P.view), dt); const r = online.race, left = r.t0 - t;
    if (r.state === 'run' && r.t0 && left > -900) { const n = left > 3000 ? '' : left > 0 ? String(Math.ceil(left / 1000)) : 'Поехали!'; if (drawCount(n) && n) beep(left > 0 ? 520 : 880, left > 0 ? 0.16 : 0.5, 0.25); } else drawCount('');
    if (r.state === 'done') nextIn(online.next - t); if (t - boardAt < 200 && t > boardAt) return; boardAt = t; const need = r.state === 'wait';
    drawBoard(online.back ? 'Возвращаюсь в мир…' : need ? 'Ждём второго игрока' : r.state === 'done' ? 'Заезд окончен' : r.t1 ? `Заезд ${r.n}` : 'Без времени', r.state === 'run' && r.t1 ? clockText(r.t1 - Math.max(t, r.t0)) : '', everyone());
  },
  show(t) { for (const P of online.players.values()) P.remote.show(t); },              // окно свёрнуто: считаем, где соперники, но не рисуем
  expose(tau) { for (const P of online.players.values()) if (P.remote.state) P.view.expose(tau, P.remote.c); },
  dots: () => [...online.players.values()].filter(P => P.remote.state && !P.remote.lost).map(P => ({ id: P.id, x: P.remote.c.pos.x, z: P.remote.c.pos.z, a: P.view.car.yaw })),
});
