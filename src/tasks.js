// tasks.js — задания: за каждое открывается своя декаль. Считаются сами, пока вы едете, — в одиночку и по сети.
// Трюк с углом засчитан, только если машину потом удалось выровнять: разворот на месте проходит через любой угол и ничего не доказывает
import { $, store, clamp } from './core.js';
import { zone, TUNNEL } from './plan.js';
import { decalOf, thumb } from './decals.js';
import { score, fmt } from './hud.js';
import { beep } from './audio.js';
import { el } from './board.js';

const pts = v => fmt(v) + ' очков', deg = v => Math.round(v) + '°', m = v => Math.round(v) + ' м';
// angle — [угол, скорость]: трюк. Остальным заданиям число за кадр даёт measure()
export const TASKS = [
  { id: 'skid', name: 'Первый след', text: 'Наберите 3 000 очков за один занос.', goal: 3000, show: pts },
  { id: 'shards', name: 'Сорок пять', text: 'Угол 45° на скорости от 60 км/ч, и потом выровнять машину.', goal: 45, angle: 60, show: deg },
  { id: 'crown', name: 'Не отпускать', text: 'Держите занос, пока множитель не дойдёт до ×6.', goal: 6, show: v => '×' + Math.floor(v) },
  { id: 'anchor', name: 'Портовый волчок', text: 'В порту сделайте три полных круга вокруг себя, не прерывая занос.', goal: 3, show: v => v.toFixed(1).replace('.', ',') + ' круга' },
  { id: 'tiger', name: 'Триста метров боком', text: 'Проедьте 300 метров одним заносом.', goal: 300, show: m },
  { id: 'wings', name: 'На взлёт', text: 'Разгонитесь на взлётной полосе аэродрома до 230 км/ч.', goal: 230, show: v => Math.floor(v) + ' км/ч' },
  { id: 'waves', name: 'Мокрое дело', text: 'Наберите 8 000 очков за один занос под дождём.', goal: 8000, show: pts },
  { id: 'sunset', name: 'Огни квартала', text: 'Наберите 8 000 очков за один занос в Ночном квартале.', goal: 8000, show: pts },
  { id: 'skull', name: 'Сквозь холм', text: 'Проедьте боком 60 метров внутри тоннеля.', goal: 60, show: m },
  { id: 'ghost', name: 'Волосок', text: 'Трижды за один занос пройдите впритирку к машине.', goal: 3, show: v => v + ' из 3' },
  { id: 'branch', name: 'Упрямый перед', text: 'Наберите 2 500 очков за один занос на переднем приводе. Подбрасывайте корму короткими рывками ручника.', goal: 2500, show: pts },
  { id: 'flame', name: 'Шестьдесят', text: 'Угол 60° на скорости от 80 км/ч, и потом выровнять машину. Легче со сборкой «Дрифт».', goal: 60, angle: 80, show: deg },
  { id: 'gauge', name: 'Семьдесят пять', text: 'Угол 75° на скорости от 100 км/ч, и потом выровнять машину. Подойдёт сборка «Дрифт» с выворотом 72° и занос без помощи.', goal: 75, angle: 100, show: deg },
];
const byId = new Map(TASKS.map(t => [t.id, t])), best = store.get('tasks', {});      // лучший результат каждого задания; не меньше цели — выполнено
export const taskOf = id => byId.get(id), bestOf = t => clamp(+best[t.id] || 0, 0, 1e7), done = t => bestOf(t) >= t.goal, locked = id => byId.has(id) && !done(byId.get(id));

// ---------------- счёт ----------------
const run = { near: 0, way: 0, spin: 0, bore: 0 }, trick = new Map(TASKS.filter(t => t.angle).map(t => [t, { hold: 0, set: false }])); let dirty = 0, wins = [];
export const nearMissed = () => { run.near++; };
function reach(t, v) {
  const old = bestOf(t); if (v <= old || old >= t.goal) return; best[t.id] = Math.round(v * 100) / 100; dirty = Math.max(dirty, 0.01); if (v < t.goal) return;
  wins.push(t); store.set('tasks', best); dirty = 0;
}
// c — машина, angle — угол заноса в градусах, ok — занос сейчас засчитывается очками, rain — идёт дождь
export function watchTasks(dt, c, angle, kmh, ok, rain) {
  const x = c.pos.x, z = c.pos.z, on = score.on, side = ok && angle > 11 && angle < 100, where = zone(x, z); if (!on) { run.near = run.way = run.spin = 0; }
  if (on) {
    reach(byId.get('skid'), score.pts); reach(byId.get('crown'), score.mult); reach(byId.get('ghost'), run.near); if (rain) reach(byId.get('waves'), score.pts); if (where === 'neon') reach(byId.get('sunset'), score.pts); if (c.T.front === 1) reach(byId.get('branch'), score.pts);
    if (side) run.way += c.speed * dt; reach(byId.get('tiger'), run.way);
    const w = c.body.angularVelocity.y * dt / (Math.PI * 2); if (where !== 'port' || Math.sign(w) !== Math.sign(run.spin) && Math.abs(run.spin) > 0.02 && Math.abs(c.body.angularVelocity.y) > 0.3) run.spin = 0; else run.spin += w; reach(byId.get('anchor'), Math.abs(run.spin));
  }
  const bore = Math.abs(x - TUNNEL.x) < TUNNEL.w && z > TUNNEL.z0 && z < TUNNEL.z1; run.bore = bore && side ? run.bore + c.speed * dt : bore && on ? run.bore : 0; reach(byId.get('skull'), run.bore); if (where === 'air' && ok) reach(byId.get('wings'), kmh);
  for (const [t, s] of trick) {
    if (angle > 110 || !ok) { s.hold = 0; s.set = false; } else if (angle >= t.goal && kmh >= t.angle) { s.hold += dt; if (s.hold > 0.2) s.set = true; } else s.hold = 0;
    if (s.set && angle < 25 && kmh > 20) { s.set = false; reach(t, t.goal); } else if (kmh >= t.angle && angle < 100 && ok) reach(t, Math.min(angle, t.goal - 1));
  }
  if (dirty && (dirty += dt) > 3) { store.set('tasks', best); dirty = 0; } if (wins.length && $('won').hidden) cheer(wins.shift());
}

// ---------------- на экране ----------------
function cheer(t) {
  const d = decalOf(t.id), box = $('won'), say = el('div'); say.append(el('b', '', `Открыта декаль «${d.name}»`), el('span', '', `Задание «${t.name}» выполнено. Декаль ждёт в гараже, в разделе «Раскраска».`)); box.replaceChildren(thumb(t.id, 112), say); box.hidden = false; [660, 880, 1320].forEach((f, i) => setTimeout(() => beep(f, 0.22, 0.16), i * 130)); setTimeout(() => { box.hidden = true; }, 6500);
}
// Страница «Задания»: сверху то, что ещё впереди
export function drawTasks() {
  $('tasks').replaceChildren(...[...TASKS].sort((a, b) => done(a) - done(b)).map(t => {
    const ok = done(t), row = el('div', ok ? 'task ok' : 'task'), say = el('div'), bar = el('div', 'bar'), fill = el('i'), now = bestOf(t); fill.style.transform = `scaleX(${clamp(now / t.goal, 0, 1)})`; bar.append(fill); say.append(el('b', '', t.name), el('span', '', t.text)); if (!ok) say.append(bar);
    row.append(thumb(t.id, 112), say, el('u', '', ok ? 'Готово' : now ? 'Лучшее: ' + t.show(now) : 'Ещё не начато')); return row;
  })); const n = TASKS.filter(done).length; $('tasks-note').textContent = n === TASKS.length ? 'Все декали открыты.' : `Открыто декалей: ${n} из ${TASKS.length}. Задания считаются сами, пока вы едете.`;
}
