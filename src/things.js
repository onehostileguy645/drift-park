// things.js — подвижные предметы в общем мире: припаркованные машины, конусы, урны. Город у всех одинаковый, поэтому по сети ходят только перемены.
// Правило одно: предмет ведёт тот, кто тронул его последним. Он рассылает положение, пока предмет движется, а когда тот замрёт — итог.
// Остальные считают его той же физикой и лишь поправляются по пакетам. Графики и сети здесь нет, проверяется в Node
import * as THREE from 'three';
import { clamp } from './util.js';

const KEEP = 250, DOUBT = 700, EVERY = 66, REC = 38, ROOM = 30, ASLEEP = 2;               // мс: сколько не отбираем предмет у того, кто его толкает; сколько ждём подтверждения; как часто рассылаем; байт на предмет; предметов в пакете
const tenth = t => Math.round(t * 10) / 10, i16 = (v, k) => clamp(Math.round(v * k), -32767, 32767);

// say(type, data) — надёжное сообщение, cast(bytes) — быстрый пакет
export function createThings(phys, say, cast) {
  const list = phys.loose.map(l => ({ l, by: 0, c: 0, t: 0, doubt: 0, live: false, p: null, q: null })), slot = new Map(phys.loose.map((l, i) => [l.body, i])), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(); let id = 0, race = 0, next = 0;
  const base = o => { o.p = o.l.body.position.clone(); o.q = o.l.body.quaternion.clone(); };          // последнее место, о котором знают все
  const mine = (o, t) => { if (o.l.body.sleepState === ASLEEP || o.by !== id && t - o.c < KEEP) return;      // прислонились к спящему предмету — он не сдвинулся, говорить не о чем
    if (o.by !== id || !o.live || t - o.c > 100) { o.by = id; o.c = tenth(t); } o.live = true; o.doubt = 0; };
  const maybe = (o, t) => { if (o.l.body.sleepState !== ASLEEP && !o.live && !o.doubt) o.doubt = t; };  // его задел соперник: решать не нам, ждём пакет от него
  const put = (o, p, r) => { const b = o.l.body; b.position.set(p.x, p.y, p.z); b.quaternion.set(r.x, r.y, r.z, r.w); b.velocity.setZero(); b.angularVelocity.setZero(); b.aabbNeedsUpdate = true; b.sleep(); o.l.moved = true; o.live = false; o.doubt = 0; };
  const later = (o, c, by) => c > o.c || c === o.c && (by <= o.by || !o.by);

  return {
    list,
    start(me, n) { id = me; race = n; phys.restore(); for (const o of list) { Object.assign(o, { by: 0, c: 0, t: 0, doubt: 0, live: false }); base(o); } },
    // ---- после каждого шага физики: кто кого коснулся ----
    step(t) {
      for (const k of phys.world.contacts) {
        const i = slot.get(k.bi), j = slot.get(k.bj); if (i === undefined && j === undefined) continue; const me = phys.car.body, A = list[i], B = list[j];
        if (A && B) { for (const [x, y] of [[A, B], [B, A]]) if (x.live && x.by === id && !y.live) mine(y, t); else if (x.doubt && !y.live) maybe(y, t); }      // предмет сбил предмет: ведёт тот же игрок
        else if (k.bi === me || k.bj === me) mine(A || B, t); else if (k.bi.rival || k.bj.rival) maybe(A || B, t);
      }
    },
    // ---- раз в кадр: рассылаем свои, проверяем сомнительные ----
    tick(t) {
      const go = []; for (const [i, o] of list.entries()) {
        const b = o.l.body; if (o.doubt && t - o.doubt > DOUBT) { put(o, o.p, o.q); continue; }        // никто не подтвердил, что предмет сбит: возвращаем
        if (o.by !== id || !o.live) continue; if (b.sleepState !== ASLEEP) { go.push(i); continue; } o.live = false; base(o); say('thing', { i, c: o.c, p: [b.position.x, b.position.y, b.position.z], q: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w] });
      }
      if (t < next || !go.length) return; next = t + EVERY;
      for (let s = 0; s < go.length; s += ROOM) {
        const part = go.slice(s, s + ROOM), out = new Uint8Array(7 + part.length * REC), v = new DataView(out.buffer); out[0] = 2; out[1] = race & 255; v.setUint32(2, Math.max(0, Math.round(t * 10)), true); out[6] = part.length;
        part.forEach((i, n) => { const o = list[i], b = o.l.body; let k = 7 + n * REC; v.setUint16(k, i, true); v.setUint32(k + 2, Math.round(o.c * 10), true); k += 6; for (const a of ['x', 'y', 'z']) { v.setFloat32(k, b.position[a], true); k += 4; } for (const a of ['x', 'y', 'z', 'w']) { v.setInt16(k, i16(b.quaternion[a], 32767), true); k += 2; } for (const a of ['x', 'y', 'z']) { v.setInt16(k, i16(b.velocity[a], 100), true); v.setInt16(k + 6, i16(b.angularVelocity[a], 1000), true); k += 2; } });
        cast(out);
      }
    },
    // ---- чужой пакет: мягко подтягиваем предмет к тому, что видит его ведущий ----
    read(from, b, now) {
      if (b.length < 7 || b[1] !== (race & 255) || b.length !== 7 + b[6] * REC) return; const v = new DataView(b.buffer, b.byteOffset, b.length), t = v.getUint32(2, true) / 10, u = clamp((now - t) / 1000, 0, 0.12);
      for (let n = 0; n < b[6]; n++) {
        let k = 7 + n * REC; const o = list[v.getUint16(k, true)], c = v.getUint32(k + 2, true) / 10; if (!o || !later(o, c, from) || o.by === from && t <= o.t) continue; k += 6; const f = () => { k += 4; return v.getFloat32(k - 4, true); }, s = m => { k += 2; return v.getInt16(k - 2, true) / m; };
        const x = f(), y = f(), z = f(); q.set(s(32767), s(32767), s(32767), s(32767)).normalize(); const vx = s(100), vy = s(100), vz = s(100), wx = s(1000), wy = s(1000), wz = s(1000); if (![x, y, z].every(e => Math.abs(e) < 1000)) continue;
        const B = o.l.body, p = B.position, tx = x + vx * u, tz = z + vz * u, ty = y + vy * Math.min(u, 0.05), far = Math.hypot(tx - p.x, ty - p.y, tz - p.z) > 1.5, g = far ? 1 : 0.35; o.by = from; o.c = c; o.t = t; o.live = true; o.doubt = 0;
        B.wakeUp(); p.set(p.x + (tx - p.x) * g, p.y + (ty - p.y) * g, p.z + (tz - p.z) * g); q2.set(B.quaternion.x, B.quaternion.y, B.quaternion.z, B.quaternion.w).slerp(q, g); B.quaternion.set(q2.x, q2.y, q2.z, q2.w); B.velocity.set(vx, vy, vz); B.angularVelocity.set(wx, wy, wz); B.aabbNeedsUpdate = true; o.l.moved = true;
      }
    },
    settle(r) { const o = list[r.i]; if (!o || !later(o, r.c, r.by)) return; o.by = r.by; o.c = r.c; put(o, { x: r.p[0], y: r.p[1], z: r.p[2] }, { x: r.q[0], y: r.q[1], z: r.q[2], w: r.q[3] }); base(o); },
    left(gone, heir, t) { for (const o of list) if (o.by === gone && o.live) { o.by = heir; o.c = tenth(t); } },        // ушёл на середине удара — за предметами досмотрит хозяин мира
  };
}
