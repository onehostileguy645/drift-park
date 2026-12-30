// board.js — общая игра на экране: таблица очков, отсчёт до старта, итоги заезда и лента событий.
// Имена приходят по сети, поэтому на страницу они попадают только как текст, никогда как разметка
import { $, clamp } from './core.js';
import { fmt } from './hud.js';

export const COLORS = ['#f5a742', '#6ec1ff', '#8fd694', '#ff8fa3'];                  // цвет игрока в таблице, на карте и над машиной
export const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
export const clockText = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
let drawn = '';

// rows: { id, name, total, live, mult, me } уже по местам
export function drawBoard(title, time, rows) {
  const key = JSON.stringify([title, time, rows]); if (key === drawn) return; drawn = key; const box = $('board'), head = el('div', 'top'); head.append(el('span', '', title), el('b', '', time));
  box.replaceChildren(head, ...rows.map(r => { const line = el('div', r.me ? 'man me' : 'man'), dot = el('i'), live = el('u', '', r.live > 100 ? `+${fmt(r.live)} ×${r.mult}` : ''); dot.style.background = COLORS[(r.id - 1) % 4]; line.append(dot, el('span', '', r.name), live, el('b', '', fmt(r.total))); return line; }));
}
// Итоги: места, очки и лучшая серия. next — через сколько секунд новый заезд
export function drawTable(rows, me, n) {
  const box = $('table'); if (!rows) { box.hidden = true; return; } box.hidden = false; const top = Math.max(...rows.map(r => r.total));
  box.replaceChildren(el('h2', '', `Заезд ${n} окончен`), el('p', '', !top ? 'Очков никто не набрал' : rows[0].id === me ? 'Победа ваша!' : `Больше всех очков: ${rows[0].name}`), ...rows.map((r, i) => {
    const line = el('div', r.id === me ? 'man me' : 'man'), dot = el('i'); dot.style.background = r.id ? COLORS[(r.id - 1) % 4] : 'var(--line)'; line.append(el('em', '', String(i + 1)), dot, el('span', '', r.name), el('u', '', r.best ? 'лучшая серия ' + fmt(r.best) : ''), el('b', '', fmt(r.total))); return line;
  }), el('p', 'next'));
}
export const nextIn = ms => { const p = $('table').querySelector('.next'), t = ms > 0 ? `Следующий заезд через ${Math.ceil(ms / 1000)} с` : 'Сейчас начнём'; if (p && p.textContent !== t) p.textContent = t; };
export function drawCount(text) { const c = $('count'); if (c.textContent === text) return false; c.textContent = text; c.classList.remove('show'); if (text) { void c.offsetWidth; c.classList.add('show'); } return true; }
export function feed(text) { const line = el('div', '', text); $('feed').prepend(line); while ($('feed').children.length > 4) $('feed').lastChild.remove(); setTimeout(() => line.remove(), 7000); }
export const clearBoard = () => { drawn = ''; $('board').replaceChildren(); $('feed').replaceChildren(); $('count').textContent = ''; $('table').hidden = true; };
export const pingText = ms => ms ? `${clamp(Math.round(ms), 1, 999)} мс` : '';
