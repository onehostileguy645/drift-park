// news.js — обновления глазами игрока: карточка «вышла новая версия», страница «Что нового» и строка с версией в настройках.
// На GitHub ходит главный процесс (update.js в корне), страница только просит его. В обычном браузере обновлений нет, и всё это спрятано
import { $, store } from './core.js';
import { el } from './board.js';
import { online } from './online.js';

const EVERY = 15 * 60000, ask = async what => (await fetch('update?' + what, { method: 'POST' })).json(), mb = n => (n / 1e6).toFixed(1).replace('.', ',') + ' МБ';
let me = null, offer = null, hush = '', state = 'idle', G = null;      // hush — версия, про которую сказали «Позже»; state: idle, load — качаем, ready — скачано, fail — не вышло

export function drawUpdate() {
  const box = $('update'), on = !!offer && !online.on && (hush !== offer.version || state !== 'idle'); box.hidden = !on; if (!on) return; const go = $('u-go');
  $('u-title').textContent = state === 'ready' ? `Версия ${offer.version} скачана` : `Вышла версия ${offer.version}`; $('u-notes').replaceChildren(...(state === 'idle' ? offer.notes.slice(0, 4) : []).map(t => el('li', '', t))); $('u-bar').hidden = state !== 'load';
  go.hidden = state === 'load'; $('u-later').hidden = state === 'load'; go.textContent = state === 'ready' ? 'Перезапустить' : state === 'fail' ? 'Ещё раз' : offer.big && !offer.near ? 'Скачать установщик' : 'Обновить';
  if (state === 'idle') $('u-text').textContent = me.failed === offer.version ? 'В прошлый раз она не запустилась, поэтому работает прежняя. Можно скачать её заново.' : offer.big ? offer.near ? `Это большое обновление, ${mb(offer.heavy + offer.size)}. Игра закроется, а установщик всё скачает и откроет её снова.` : 'Это большое обновление, для него нужен новый установщик. Настройки, рекорды и скины останутся.' : `Скачать нужно ${mb(offer.size)}. Настройки, рекорды и скины останутся.`;
}
async function look(byHand) {
  if (!me?.can || state === 'load' || state === 'ready') return; const say = t => { if (byHand) $('ver-note').textContent = t; }; say('Проверяю…'); let r; try { r = await ask('check'); } catch { r = { ok: false }; }
  if (!r.ok) { say('Не удалось узнать о новых версиях. Проверьте интернет.'); return; } offer = r.newer ? r : null; if (byHand) hush = ''; say(offer ? `Вышла версия ${r.version}: карточка справа.` : 'У вас самая новая версия.'); drawUpdate();
}
const show = (s, text) => { state = s; $('u-text').textContent = text; drawUpdate(); };
async function get() {
  if (state === 'ready') { ask('restart'); return; } if (offer.big) { ask('setup'); if (!offer.near) $('u-text').textContent = 'Установщик скачивает браузер. Закройте игру и откройте его.'; return; } const bar = $('u-bar').firstElementChild; bar.style.transform = 'scaleX(0)'; show('load', 'Скачиваю…'); let end = '! нет связи', rest = '';
  try {
    const r = (await fetch('update?get', { method: 'POST' })).body.getReader(), dec = new TextDecoder(); for (;;) { const { done, value } = await r.read(); if (done) break; const l = (rest + dec.decode(value, { stream: true })).split('\n'); rest = l.pop(); for (const s of l) if (/^\d+$/.test(s)) { bar.style.transform = `scaleX(${Math.min(1, s / offer.size)})`; $('u-text').textContent = `Скачиваю: ${mb(+s).replace(' МБ', '')} из ${mb(offer.size)}`; } else end = s; }
  } catch { /* причина уже записана */ }
  if (end !== 'ok') { show('fail', `Не получилось: ${end.replace(/^! ?/, '')}. Игра работает как раньше.`); return; } show('ready', G.idle() ? 'Перезапускаю игру…' : 'Новая версия запустится после перезапуска.'); if (G.idle()) setTimeout(() => ask('restart'), 900);
}

// game: idle() — человек в меню, и перезапуск ему не помешает; open(page) — показать страницу меню
export async function buildNews(game) {
  G = game; try { const r = await fetch('update'); if (r.ok) me = await r.json(); } catch { /* обычный браузер */ } if (!me) { $('ver').hidden = true; return; }
  let list = []; try { list = await (await fetch('whatsnew.json')).json(); } catch { /* страница останется пустой */ } const mine = list.find(v => v.version === me.version); $('news-title').textContent = 'Что нового в ' + me.version; $('news').replaceChildren(...(mine?.notes || []).map(t => el('li', '', t)));
  $('ver-text').textContent = 'Версия ' + me.version; $('ver-check').hidden = !me.can; $('ver-check').addEventListener('click', () => look(true)); $('u-go').addEventListener('click', get); $('u-later').addEventListener('click', () => { hush = offer.version; state = state === 'ready' ? 'ready' : 'idle'; $('update').hidden = true; });
  // после обновления один раз рассказываем, что изменилось. Новичку это ни к чему
  const seen = store.get('seen', ''), known = seen || store.get('name', '') || store.get('best', 0); if (seen !== me.version) { store.set('seen', me.version); if (known && mine) game.open('news'); }
  ask('alive'); look(false); setInterval(() => look(false), EVERY);
}
