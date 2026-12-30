// garage.js — экран тюнинга: ползунки, готовые сборки и характеристики. Каждое движение ползунка сразу уходит
// в физику и в модель машины через apply(), поэтому то, что видно на экране, так же и поедет
import { $, store, clamp } from './core.js';
import { PARTS, PRESETS, STATS, STOCK, specs, tidy } from './tuning.js';

export const garage = { tune: tidy(store.get('tune')), look: 'side' };
const el = (tag, cls, text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
const same = (a, b) => Object.keys(STOCK).every(k => k === 'rimC' || Math.abs(a[k] - b[k]) < 1e-6), base = specs(STOCK), rows = [], bars = [];
let apply = () => {}, tab = 0, saving = 0;

export function setTune(t) { garage.tune = tidy(t); refresh(); apply(garage.tune); clearTimeout(saving); saving = setTimeout(() => store.set('tune', garage.tune), 250); }
function touch(p) { garage.look = p.look; $('about').textContent = p.about; }
function change(p, v) { touch(p); setTune({ ...garage.tune, [p.k]: v }); }

function makeRow(p, page) {
  const box = el('div', 'row'), name = el('label', '', p.name), val = el('output'), r = { p, page, box, val }; box.append(name);
  if (p.list || p.colors) {
    r.seg = el('div', p.list ? 'seg' : 'dots'); (p.list || p.colors).forEach((e, i) => { const b = el('button', '', p.list ? e.name : ''); if (p.colors) { b.title = e[0]; b.setAttribute('aria-label', e[0]); b.style.background = '#' + e[1].toString(16).padStart(6, '0'); } b.addEventListener('click', () => change(p, i)); r.seg.append(b); }); r.seg.setAttribute('role', 'group'); r.seg.setAttribute('aria-label', p.name); box.append(r.seg); box.classList.add('wide');
  } else {
    r.input = Object.assign(el('input'), { type: 'range', min: p.min, max: p.max, step: p.step, id: 'tune-' + p.k }); name.htmlFor = r.input.id; r.input.addEventListener('input', () => change(p, +r.input.value)); r.input.addEventListener('dblclick', () => change(p, STOCK[p.k])); box.append(r.input, val);
  }
  box.addEventListener('pointerenter', () => { $('about').textContent = p.about; }); box.addEventListener('focusin', () => touch(p)); $('parts').append(box); rows.push(r);
}

function refresh() {
  const t = garage.tune, s = specs(t);
  for (const { p, page, box, val, seg, input } of rows) { box.hidden = page !== tab; if (seg) [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', i === t[p.k])); else if (input) { input.value = t[p.k]; val.textContent = p.show(t[p.k]); val.classList.toggle('moved', Math.abs(t[p.k] - STOCK[p.k]) > 1e-6); } }
  [...$('tabs').children].forEach((b, i) => b.setAttribute('aria-pressed', i === tab)); [...$('presets').children].forEach((b, i) => b.setAttribute('aria-pressed', same(t, { ...STOCK, ...PRESETS[i][1] })));
  STATS.forEach(({ k, show, from, to }, i) => {                 // полоса растёт, когда машина становится лучше; риска — сток
    const { fill, mark, val } = bars[i], at = v => clamp((v - from) / (to - from), 0.02, 1), d = at(s[k]) - at(base[k]); fill.style.transform = `scaleX(${at(s[k])})`; mark.style.left = at(base[k]) * 100 + '%'; val.textContent = show(s[k], base[k]); val.className = Math.abs(d) < 0.012 ? '' : d > 0 ? 'up' : 'down';
  });
}

export function buildGarage(fn) {
  apply = fn; PRESETS.forEach(([name, o]) => { const b = el('button', '', name); b.addEventListener('click', () => { garage.look = 'side'; setTune({ ...STOCK, ...o, rimC: garage.tune.rimC }); }); $('presets').append(b); });
  const paint = el('div', 'row wide'), dots = el('div', 'dots'); dots.id = 'gpaints'; paint.append(el('label', '', 'Цвет'), dots); $('parts').append(paint); rows.push({ p: {}, page: 0, box: paint });
  PARTS.forEach(([name, list], i) => { const b = el('button', '', name); b.addEventListener('click', () => { tab = i; touch(list[0]); refresh(); }); $('tabs').append(b); list.forEach(p => makeRow(p, i)); });
  for (const { name } of STATS) { const box = el('div', 'stat'), bar = el('div', 'bar'), fill = el('i'), mark = el('u'), val = el('b'); bar.append(fill, mark); box.append(el('span', '', name), bar, val); $('stats').append(box); bars.push({ fill, mark, val }); }
  $('about').textContent = PARTS[0][1][0].about; refresh();
}
