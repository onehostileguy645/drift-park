// net.js — связь страницы с сетью и часы общего мира. Сами сокеты живут в главном процессе (lan.js), сюда проведён только узкий мостик (preload.js).
// Игра, открытая в обычном браузере, моста не имеет: там доступна только одиночная езда
import { clamp } from './util.js';

const bridge = window.lan;
export const net = {
  ok: !!bridge,
  send(what, data) { bridge?.send(what, data); },
  say(type, data = {}) { bridge?.send('say', [type, data]); },             // надёжно и по порядку
  cast(bytes) { bridge?.send('pkt', bytes); },                             // быстро, но может потеряться
  on(fn) { bridge?.on(fn); },
  addresses: async () => bridge ? await bridge.addresses() : [],
  quit() { if (bridge) bridge.quit(); else window.close(); },
};

// Часы мира, мс. Спрашиваем у мира время и считаем, что ответ шёл ровно полпути. Точнее всего самый быстрый ответ из последних:
// он меньше других простоял в очередях. Подводим плавно, иначе чужие машины дёргались бы при каждой поправке
export const clock = {
  off: 0, rtt: 0, seen: [], goal: 0, next: 0, burst: 0,
  now: () => performance.now() + clock.off,
  set(t) { Object.assign(clock, { off: t - performance.now(), goal: t - performance.now(), seen: [], next: 0, burst: 8 }); },
  tick(dt) {
    const t = performance.now(), d = clock.goal - clock.off; clock.off += Math.abs(d) > 80 ? d : clamp(d, -dt * 12, dt * 12);
    if (t < clock.next) return; clock.next = t + (clock.burst-- > 0 ? 120 : 1000); const b = new Uint8Array(9); new DataView(b.buffer).setFloat64(1, t, true); net.cast(b);
  },
  pong(b) {
    if (b.length !== 17) return; const v = new DataView(b.buffer, b.byteOffset, b.length), t = performance.now(), sent = v.getFloat64(1, true), rtt = t - sent; if (!(rtt >= 0 && rtt < 5000)) return;
    clock.seen.push({ rtt, off: v.getFloat64(9, true) + rtt / 2 - t }); if (clock.seen.length > 14) clock.seen.shift(); const best = clock.seen.reduce((a, q) => q.rtt < a.rtt ? q : a); clock.goal = best.off; clock.rtt += (rtt - clock.rtt) * (clock.rtt ? 0.25 : 1);
  },
};
