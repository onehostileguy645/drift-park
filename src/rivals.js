// rivals.js — соперник на экране: машина с его тюнингом и краской, дым, следы, свет, звук и имя над крышей
import * as THREE from 'three';
import { $, scene, camera, V3, clamp, sstep, ease } from './core.js';
import { addCar, PAINTS } from './car.js';
import { clean } from './skin.js';
import { recount } from './post.js';
import { now } from './light.js';
import { voice, popSound } from './audio.js';
import { fmt } from './hud.js';
import { COLORS, el } from './board.js';

const FAR = 420, CLOSE = 45;                                 // м: дальше FAR машину не рисуем, дальше CLOSE прячем салон и мелочь
const rel = V3(), side = V3(), at = V3(), out = V3();

// Подписи машин, которые на экране рядом: ближняя остаётся на месте, дальняя плавно поднимается над ней
export function spread(views, dt) {
  const l = views.filter(v => v.spot).sort((a, b) => a.spot.d - b.spot.d), near = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2;
  l.forEach((v, i) => { const s = v.spot; s.top = s.y; for (let k = 0; k < i; k++) for (const { spot: o } of l.slice(0, i)) if (near(o, s) && Math.abs(o.top - s.top) < 19) s.top = o.top - 19; v.lift += (s.y - s.top - v.lift) * ease(10, dt); v.place(s.x, s.y - v.lift); });
}

// slot — место соперника (1…3): у каждого своя модель, свои следы и свой голос. Модель собираем один раз и дальше только прячем и перенастраиваем
export function createRival(fx, slot) {
  const car = addCar(), snd = voice(), puff = [0, 0, 0, 0], tag = el('div', 'tag'), name = el('span'), live = el('b'); tag.append(name, live); $('tags').append(tag); let pops = null, shown = '', still = null, here = true, worn = '', film = null; const bare = clean();
  const show = (on, close) => { car.show(on, close); if (on !== here) { here = on; scene[on ? 'add' : 'remove'](car.group, car.blob); recount(); } };      // спрятанную машину убираем со сцены: в одиночной игре на неё не должно уходить ничего
  const hide = () => { show(false); tag.style.opacity = 0; snd.mute(); };
  hide();
  return {
    car, hide, spot: null, lift: 0, place(x, y) { tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`; },
    // тот же расчёт, что и у хозяина машины: ширина, длина, спойлер и диски получаются до точки такими же
    look(look, T) { car.tune(look.tune, T); },
    paint(look, skin) { const s = skin || bare, hex = s.color ?? PAINTS[look.paint % PAINTS.length][1]; if (worn === hex && film === s) return; worn = hex; film = s; car.wear(s, hex); },      // skin — раскраска из гаража соперника, null — обычная краска
    clear() { hide(); pops = null; puff.fill(0); fx.breakSkids(slot); },
    // R — прогноз из remote.js, P — игрок { id, name, look }
    frame(dt, R, P, width) {
      const { c, state: s } = R; this.spot = null; if (!s || R.lost) { hide(); return; } rel.subVectors(c.pos, camera.position); const d = rel.length(), on = d < FAR; show(on, d < CLOSE); car.pose(c, dt);
      if (on) { const dark = now.key === 'night'; car.lights(now.lamp ? dark || now.rain ? 1 : 0.6 : 0, c.brake > 0.1 ? 1 : 0, c.rev, dark ? 9 : 3); }      // чем темнее улица, тем заметнее на ней свет фар
      if (s.jump !== this.jump) { this.jump = s.jump; fx.breakSkids(slot); } if (dt > 0 && s.mode !== 'photo') fx.tyres(dt, c, car.dir, puff, width, slot, d < 60 ? 0.8 : d < 140 ? 0.45 : 0.2);
      // хлопок в выпуске у него уже прозвучал: номер хлопка вырос — повторяем с тем же пламенем
      if (s.pops !== pops) { if (pops !== null && s.pop > 0) { popSound(s.pop, d); if (s.pop > 0.3 && d < 120) for (const p of car.pipes) if (Math.random() < 0.3 + s.pop) fx.flame(at.copy(p).applyMatrix4(car.group.matrixWorld), out.copy(car.dir).negate(), 0.2 + s.pop * 0.5 + Math.random() * 0.2); } pops = s.pops; }
      side.setFromMatrixColumn(camera.matrixWorld, 0); const v = c.body.velocity, away = ((v.x - fx.camV.x) * rel.x + (v.z - fx.camV.z) * rel.z) / Math.max(d, 1); snd.update(c, d, rel.dot(side) / Math.max(d, 1), 343 / (343 + clamp(away, -90, 90)), now.wet);
      // имя над крышей: вдали тает, за спиной не показываем
      at.copy(c.pos); at.y += 1.2 + d * 0.012; at.project(camera); const ok = at.z < 1 && Math.abs(at.x) < 1.1 && Math.abs(at.y) < 1.1, text = s.pts > 100 ? `+${fmt(s.pts)}` : s.mode === 'play' ? '' : { pause: 'пауза', garage: 'в гараже', photo: 'снимает' }[s.mode], key = P.name + text;
      tag.style.opacity = ok ? (0.95 * (1 - sstep(60, 230, d))).toFixed(2) : 0; if (ok && d < 230) this.spot = { x: (at.x * 0.5 + 0.5) * innerWidth, y: (0.5 - at.y * 0.5) * innerHeight, d, w: key.length * 8 + 14, top: 0 };
      if (key !== shown) { shown = key; name.textContent = P.name; live.textContent = text; tag.style.color = COLORS[(P.id - 1) % 4]; }
    },
    // фоторежим: пока открыт затвор, соперник едет вместе со всеми. tau — момент внутри выдержки, null — съёмка закончена
    expose(tau, c) {
      if (tau === null) { still = null; return; } if (!still) car.blur(0, 0); still ||= { p: car.group.position.clone(), b: car.blob.position.clone(), v: V3(c.body.velocity.x, 0, c.body.velocity.z), a: car.wheels.map(w => w.spin.rotation.x) };
      car.group.position.copy(still.p).addScaledVector(still.v, tau); car.blob.position.copy(still.b).addScaledVector(still.v, tau); car.wheels.forEach((w, i) => { w.spin.rotation.x = still.a[i] + c.wheels[i].w * tau; }); car.sync();
    },
  };
}
