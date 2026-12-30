// menu.js — начальный экран и пауза: страницы, выбор стрелками и геймпадом, создание мира и вход в чужой
import { $, store, opt } from './core.js';
import { net, clock } from './net.js';
import { HALF } from './plan.js';
import { online, myName } from './online.js';
import { COLORS, el, pingText } from './board.js';
import { TRIPS } from './hud.js';
import { drawTasks } from './tasks.js';
import { drawUpdate } from './news.js';

const PAGES = ['home', 'pause', 'host', 'join', 'set', 'map', 'tasks', 'news'], ONLY = 'Играть по сети можно только в самой программе: в браузере это недоступно.', NEAR = { evening: 'закат', night: 'ночь', day: 'день' };
const world = { name: '', time: opt.time, rain: opt.rain, len: 5, hit: true, ...store.get('world', {}) }; let page = '', root = 'home', cards = new Map(), sweep = 0, own = [], sure = false;

// Строки страницы: кнопки одной группы стоят рядом. Вверх и вниз ходим по строкам, влево и вправо — внутри строки
const rows = () => { const m = new Map(); for (const e of document.querySelectorAll(`#page-${page} button, #page-${page} input, #update button`)) if (!e.disabled && e.offsetParent) { const g = e.closest('.seg, .dots, .acts, .addr') || e; if (!m.has(g)) m.set(g, []); m.get(g).push(e); } return [...m.values()]; };
const go = e => { e?.focus({ preventScroll: true }); e?.scrollIntoView({ block: 'nearest' }); }, chosen = r => r?.find(e => e.getAttribute('aria-pressed') === 'true') || r?.[0];
export const menu = {
  get page() { return page; },
  // root: home — начальный экран, pause — пауза. С остальных страниц «Назад» возвращает сюда
  open(r, note = '') { root = r; $('home-note').textContent = note; show(r); },
  close() { if (page === 'join') seek(false); page = ''; }, show: p => show(p),
  back() { if (online.wait) { online.cancel(); busy(false); return true; } if (page === root) return false; show(root); return true; },
  move(d) { const l = rows(), i = l.findIndex(r => r.includes(document.activeElement)), r = l[i < 0 ? 0 : (i + d + l.length) % l.length]; go(chosen(r)); },
  side(d) {
    const at = document.activeElement; if (at?.type === 'range') { at.value = +at.value + d * 0.1; at.dispatchEvent(new Event('input', { bubbles: true })); return; }
    const r = rows().find(r => r.includes(at)); if (r) go(r[(r.indexOf(at) + d + r.length) % r.length]);
  },
  press() { document.activeElement?.click?.(); },
  refused(text) { busy(false); $(page === 'host' ? 'host-bad' : 'join-bad').textContent = text; },
  changed() { if (page === 'pause') crew(); if (page === 'join') list(); },
};
function show(p) {
  const from = page; if (page === 'join' && p !== 'join') seek(false); clearInterval(sweep); page = p; sure = false; for (const n of PAGES) $('page-' + n).hidden = n !== p; $('cover').hidden = p !== 'home'; $('host-bad').textContent = $('join-bad').textContent = '';
  for (const e of document.querySelectorAll('#screen .alone')) e.hidden = online.on; for (const e of document.querySelectorAll('#screen .mine')) e.hidden = !(online.on && online.host);
  if (p === 'pause') { $('pause-title').textContent = online.on ? online.world.name : 'Пауза'; $('leave').textContent = !online.on ? 'В главное меню' : online.host ? 'Закрыть мир' : 'Выйти из мира'; known = ''; crew(); if (online.on) { invite(); sweep = setInterval(crew, 1000); } }
  if (p === 'host') { if (!world.set) { world.time = opt.time; world.rain = opt.rain; } $('h-name').value = myName(); $('h-world').value = world.name || `Мир: ${myName()}`; mark(); address(); }
  drawUpdate(); if (p === 'tasks') drawTasks(); if (p === 'map') { map(-1); if (online.on) sweep = setInterval(() => map(hot), 250); } if (p === 'join') { $('j-name').value = myName(); seek(true); } busy(false); $('screen').scrollTop = 0; (p === 'join' ? $('j-addr') : p === 'host' ? $('h-go') : from && rows().flat().find(e => e.dataset.go === from) || chosen(rows()[0]))?.focus({ preventScroll: true });      // «Назад» выделяет тот пункт, из которого пришли
}
const busy = on => { $('h-go').disabled = $('j-go').disabled = on || !net.ok; $('h-go').textContent = on ? 'Создаю…' : 'Создать'; $('j-go').textContent = on ? 'Вхожу…' : 'Войти'; for (const { box } of cards.values()) box.disabled = on; };

// ---------------- игроки на паузе ----------------
let known = '', pings = new Map();
function crew() {                                            // строки строим заново, только когда кто-то зашёл или вышел: иначе кнопка «Убрать» исчезала бы из-под мыши
  $('crew').hidden = !online.on; if (!online.on) return; const all = [{ id: online.id, name: online.name, me: true, ping: clock.rtt }, ...[...online.players.values()].map(P => ({ id: P.id, name: P.name, ping: P.remote.state?.ping }))].sort((a, b) => a.id - b.id), key = JSON.stringify(all.map(p => [p.id, p.name]));
  if (key !== known) {
    known = key; pings = new Map(); $('crew-list').replaceChildren(...all.map(p => {
      const row = el('div', p.me ? 'man me' : 'man'), dot = el('i'), ping = el('u'); dot.style.background = COLORS[(p.id - 1) % 4]; row.append(dot, el('span', '', p.name), ping); pings.set(p.id, ping);
      if (online.host && !p.me) { const b = el('button', 'link', 'Убрать'); b.setAttribute('aria-label', 'Убрать из мира: ' + p.name); b.addEventListener('click', () => online.kick(p.id)); row.append(b); } else row.append(el('b')); return row;
    }));
  }
  for (const p of all) { const t = p.id === 1 ? 'хозяин' : pingText(p.ping), u = pings.get(p.id); if (u.textContent !== t) u.textContent = t; }
}
// Как к этому миру зайти: адрес и, если Radmin не запущен, что с этим делать
async function invite() {
  const box = $('crew-note'); if (!online.host) { box.textContent = 'Время, погоду и заезды выбирает хозяин мира.'; return; } own = await net.addresses(); const a = own[0]; if (!a) { box.textContent = 'Этот компьютер не подключён к сети: друзья войти не смогут.'; return; }
  const code = el('b', '', a.addr + (online.port && online.port !== 28360 ? ':' + online.port : '')), copy = el('button', 'link', 'Скопировать'); copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(code.textContent); copy.textContent = 'Скопировано'; } catch { copy.textContent = 'Выделите адрес мышью'; } });
  box.replaceChildren(a.radmin ? 'Друзья увидят мир на странице «Присоединиться». Если его там нет, пусть введут адрес: ' : 'Radmin VPN не запущен, поэтому войти могут только из вашей домашней сети. Адрес: ', code, ' ', copy);
}

// ---------------- карта ----------------
let map = () => {}, hot = -1;
function buildTrips(game) {
  map = i => { hot = i; game.map(i); }; const c = $('bigmap'), spot = e => { const b = c.getBoundingClientRect(), k = HALF * 2 / b.width; return [(e.clientX - b.left) * k - HALF, (e.clientY - b.top) * k - HALF]; };
  $('trips').append(...TRIPS.map(([name, x, z, a], i) => { const b = el('button', '', name); b.addEventListener('click', () => game.travel(x, z, a)); b.addEventListener('focus', () => map(i)); return b; })); c.addEventListener('click', e => game.travel(...spot(e)));
}

// ---------------- создать мир ----------------
const HSEG = { htime: ['time', v => v], hweather: ['rain', v => v === '1'], hlen: ['len', v => +v], hhit: ['hit', v => v === '1'] };
const mark = () => { for (const [id, [k, f]] of Object.entries(HSEG)) for (const b of $(id).children) b.setAttribute('aria-pressed', f(b.dataset.v) === world[k]); };
async function address() {
  if (!net.ok) { $('host-note').textContent = ONLY; return; } own = await net.addresses(); const r = own.find(a => a.radmin);
  $('host-note').textContent = `${r ? `Radmin VPN включён, ваш адрес ${r.addr}.` : 'Radmin VPN не запущен: сейчас войти смогут только из вашей домашней сети. Чтобы играть через интернет, включите Radmin VPN, и пусть друзья зайдут в вашу сеть.'} Когда Windows спросит про доступ игры к сети, нажмите «Разрешить».`;
}
function create() {
  if (!net.ok || online.wait || online.on) return; const n = $('h-name').value.trim(); if (n) store.set('name', n.slice(0, 16)); world.name = $('h-world').value.trim(); store.set('world', { name: world.name, len: world.len, hit: world.hit });
  busy(true); $('host-bad').textContent = ''; online.create({ name: world.name || `Мир: ${myName()}`, time: world.time, rain: world.rain, len: world.len, hit: world.hit });
}

// ---------------- присоединиться ----------------
function seek(on) { clearInterval(sweep); cards.clear(); $('worlds').replaceChildren(); online.seek(on && net.ok); if (on) { sweep = setInterval(list, 1000); list(); } }
function list() {
  const t = performance.now(); for (const [id, w] of online.worlds) if (t - w.seen > 4500) online.worlds.delete(id); for (const [id, c] of cards) if (!online.worlds.has(id)) { c.box.remove(); cards.delete(id); }
  for (const [id, w] of online.worlds) {
    let c = cards.get(id); if (!c) { const box = el('button', 'world'), t = ['b', 'span', 'span', 'span'].map(k => el(k)); box.append(...t); box.addEventListener('click', () => { const q = online.worlds.get(id); if (q?.same) join(q.addr, q.port); }); $('worlds').append(box); cards.set(id, c = { box, t }); }
    [w.name, `${w.n} из ${w.max}`, `${w.host}, ${NEAR[w.time] || ''}${w.rain ? ', дождь' : ''}, ${w.len ? `заезд ${w.len} мин` : 'без времени'}`, w.same ? pingText(w.ping) : 'другая версия'].forEach((v, i) => { if (c.t[i].textContent !== v) c.t[i].textContent = v; }); c.box.classList.toggle('other', !w.same || w.n >= w.max);
  }
  $('join-note').textContent = !net.ok ? ONLY : online.worlds.size ? '' : 'Ищу миры рядом… Вы и хозяин мира должны быть в одной сети Radmin VPN или в одном Wi-Fi. Если мир не появился, введите адрес хозяина: в Radmin VPN он написан рядом с именем компьютера.';
}
function join(host, port) { if (online.wait || online.on || !net.ok) return; const n = $('j-name').value.trim(); if (n) store.set('name', n.slice(0, 16)); busy(true); $('join-bad').textContent = ''; online.join(host, port); }
function dial() { const m = $('j-addr').value.trim().match(/^([\w.-]+?)(?::(\d{2,5}))?$/); if (!m) { $('join-bad').textContent = $('j-addr').value.trim() ? 'Адрес не похож на настоящий. Нужны четыре числа через точку, например 26.10.20.30.' : 'Введите адрес хозяина мира.'; $('j-addr').focus(); return; } join(m[1], +(m[2] || 28360)); }

// game — что умеет сама игра: solo, resume, tune, photo, leave
export function buildMenu(game) {
  buildTrips(game); const act = {
    ...game, back: () => menu.back(), quit: () => net.quit(), race() { online.restart(); game.resume(); },
    leave() { if (online.host && online.players.size && !sure) { sure = true; $('leave').textContent = 'Закрыть для всех?'; return; } game.leave(); },      // мир закроется у всех, поэтому переспрашиваем
  };
  $('screen').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.go) show(b.dataset.go); else if (b.dataset.do) act[b.dataset.do](); }); for (const b of document.querySelectorAll('[data-do=quit]')) b.hidden = !net.ok;      // вкладку браузера страница сама закрыть не может
  $('screen').addEventListener('pointerover', e => e.target.closest('.list button')?.focus({ preventScroll: true }));
  for (const [id, [k, f]] of Object.entries(HSEG)) $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (b) { world[k] = f(b.dataset.v); if (k === 'time' || k === 'rain') world.set = true; mark(); } });
  $('h-go').addEventListener('click', create); $('j-go').addEventListener('click', dial); for (const [id, fn] of [['h-name', create], ['h-world', create], ['j-addr', dial], ['j-name', () => $('j-addr').focus()]]) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
  $('h-name').addEventListener('input', () => { if (!world.name) $('h-world').value = `Мир: ${$('h-name').value.trim() || myName()}`; });
}
