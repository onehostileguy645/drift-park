// lan.js — игра по сети: мир на компьютере хозяина, вход в чужой мир и поиск миров рядом. Работает в главном процессе Electron,
// потому что странице сокеты недоступны. Важное (кто зашёл, тюнинг, очки) идёт по TCP и не теряется, а положение машин — по UDP:
// опоздавший пакет ждать незачем, следующий уже в пути. Об Electron модуль не знает, поэтому его можно проверять в Node
const net = require('net'), dgram = require('dgram'), os = require('os'), crypto = require('crypto'), fs = require('fs'), path = require('path');

// Отпечаток всего, что у игроков обязано совпадать: город, физика, тюнинг, раскраска и сам обмен. По сети едут только изменения, поэтому с разной картой
// люди молча оказались бы в разных городах. Поменяли любой из этих файлов — версия другая, и вход об этом честно скажет
const PROTO = ['lan.js', ...['util', 'plan', 'city', 'props', 'places', 'physics', 'tuning', 'remote', 'things', 'skin', 'decals'].map(f => `src/${f}.js`)].reduce((h, f) => { try { return h.update(fs.readFileSync(path.join(__dirname, f))); } catch { return h.update(f); } }, crypto.createHash('sha1')).digest('hex').slice(0, 12);
const PORT = 28360, PORTS = 4, MAX = 4, LOST = 10000, BREAK = 12000, READY = 6000;       // порт, сколько соседних пробовать, игроков в мире; мс: молчание до отключения, показ таблицы, отсчёт до старта
const BIND = process.env.DRIFT_BIND || '0.0.0.0';            // в проверках мир открывается только для этого компьютера
const LETTER = 262144, FILM = 240000;                        // самое длинное письмо и самая длинная раскраска в нём, байт
const DATA = 0x44, ASK = 0x51, ANSWER = 0x52, ASK_SIZE = 512;                             // первый байт датаграммы
const wall = () => performance.now();

// ---------------- проверка всего, что пришло по сети ----------------
const text = (s, n) => typeof s === 'string' ? [...s.replace(/[\p{C}\p{Z}]+/gu, ' ').trim()].slice(0, n).join('').trim() : '';
const whole = v => Number.isFinite(v) ? Math.min(1e12, Math.max(0, Math.round(v))) : 0;
const nums = (l, n) => Array.isArray(l) && l.length === n && l.every(v => Number.isFinite(v) && Math.abs(v) < 1e4);
const looks = o => { const tune = {}; for (const [k, v] of Object.entries(o?.tune || {}).slice(0, 40)) if (/^\w{1,12}$/.test(k) && Number.isFinite(v)) tune[k] = v; return { paint: whole(o?.paint) % 100, tune }; };
const film = s => typeof s === 'string' && s.length <= FILM && /^[A-Za-z0-9+/=]*$/.test(s) ? s : '';       // что внутри, хозяин мира не разбирает: проверит игра того, кто получит
const rules = (old, w = {}) => ({ time: ['evening', 'night', 'day'].includes(w.time) ? w.time : old.time, rain: typeof w.rain === 'boolean' ? w.rain : old.rain, hit: typeof w.hit === 'boolean' ? w.hit : old.hit, len: [0, 3, 5, 10].includes(w.len) ? w.len : old.len });

// ---------------- сообщения внутри потока TCP: длина, вид (0 — JSON, 1 — двоичные данные), содержимое ----------------
const frame = (kind, body) => { const h = Buffer.allocUnsafe(5); h.writeUInt32LE(body.length, 0); h[4] = kind; return Buffer.concat([h, body]); };
const letter = (type, data) => frame(0, Buffer.from(JSON.stringify([type, data])));
function reader(sock, on) {
  let buf = Buffer.alloc(0);
  sock.on('data', d => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 5 && !sock.destroyed) {
      const n = buf.readUInt32LE(0); if (n > LETTER) { sock.destroy(); return; } if (buf.length < 5 + n) return;
      const kind = buf[4], body = buf.subarray(5, 5 + n); buf = buf.subarray(5 + n);
      if (kind === 1) { on(null, body); continue; }
      let m; try { m = JSON.parse(body.toString('utf8')); } catch { sock.destroy(); return; } if (Array.isArray(m) && typeof m[0] === 'string') on(m[0], m[1] ?? {});
    }
  });
}
// Датаграмма с данными: чья она, секретное число игрока и само содержимое. По числу мир узнаёт своих, чужой пакет отбросит
const pack = (id, token, body) => { const b = Buffer.allocUnsafe(6 + body.length); b[0] = DATA; b[1] = id; b.writeUInt32LE(token, 2); b.set(body, 6); return b; };

// ---------------- сети этого компьютера ----------------
const num = a => a.split('.').reduce((s, v) => s * 256 + +v, 0), dots = n => [24, 16, 8, 0].map(s => n >>> s & 255).join('.');
// all — адрес «всем в этой сети». Общий 255.255.255.255 не годится: Windows отправляет его только в одну сеть, и Radmin остался бы без вопроса
const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([name, l]) => l.filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map(a => ({ name, addr: a.address, all: dots((num(a.address) | ~num(a.netmask)) >>> 0), radmin: /radmin/i.test(name) || a.address.startsWith('26.') }))).sort((a, b) => b.radmin - a.radmin);

// ---------------- мир на этом компьютере ----------------
const listen = (srv, port) => new Promise((ok, no) => { srv.once('error', no); srv.listen({ port, host: BIND, exclusive: true }, () => { srv.off('error', no); ok(); }); });
const bind = (u, port) => new Promise((ok, no) => { u.once('error', no); u.bind({ port, address: BIND, exclusive: true }, () => { u.off('error', no); ok(); }); });

// emit(type, data) — сообщения для игры хозяина. Он такой же игрок, как остальные, только его «сеть» — вызов функции
async function openWorld({ me, world, version }, emit) {
  const born = wall(), now = () => wall() - born, id = crypto.randomBytes(6).toString('hex'), players = new Map(), gone = new Map(), things = new Map(), banned = new Set();
  const info = { name: text(world?.name, 28) || 'Мир', ...rules({ time: 'evening', rain: false, hit: true, len: 5 }, world) };
  // Заезд: wait — ждём второго игрока, run — идёт (до t0 — отсчёт), done — показываем таблицу. t1 = 0 — без ограничения времени
  let race = info.len ? { n: 0, state: 'wait', t0: 0, t1: 0 } : { n: 1, state: 'run', t0: 0, t1: 0 }, next = 0, tcp, udp, port, closed = false;

  const card = P => ({ id: P.id, name: P.name, look: P.look, total: P.total, best: P.best });
  const all = (type, data, but) => { for (const P of players.values()) if (P !== but) P.link.send(type, data); };
  function start(delay = READY) {
    next = 0; const t0 = now() + delay; race = { n: race.n + 1, state: 'run', t0, t1: info.len ? t0 + info.len * 60000 : 0 }; gone.clear(); things.clear();
    for (const P of players.values()) P.total = P.best = 0; all('race', race);
  }
  function finish() {                                        // очки ушедших до конца заезда тоже показываем
    const rows = [...[...players.values()].map(P => ({ id: P.id, name: P.name, total: P.total, best: P.best })), ...[...gone.values()].filter(g => g.total).map(g => ({ id: 0, ...g }))].sort((a, b) => b.total - a.total || b.best - a.best);
    race = { ...race, state: 'done' }; next = now() + BREAK; all('table', { race, rows: rows.slice(0, 8) });
  }
  function tick() {
    const t = now(); for (const P of [...players.values()]) if (P.link.far && t - P.seen > LOST) drop(P, 'lost');
    for (const P of players.values()) if (P.fresh && t - P.inked > 1000) { P.fresh = false; P.inked = t; all('skin', { id: P.id, skin: P.skin }, P); }      // раскраска длинная: не чаще раза в секунду и только последняя
    if (race.state === 'run' && race.t1 && t > race.t1 + 1500) finish();       // полторы секунды — чтобы дошли последние очки
    if (next && t > next) { if (players.size > 1) start(); else { next = 0; race = { ...race, state: 'wait', t0: 0, t1: 0 }; all('race', race); } }
  }
  function enter(hello, link) {
    const uid = text(hello.uid, 40) || crypto.randomBytes(8).toString('hex'), no = why => { link.close('no', { why }); return null; };
    if (link.far) { if (hello.proto !== PROTO) { link.close('no', { why: 'version', version, mine: text(hello.version, 12) }); return null; } if (banned.has(uid)) return no('kick'); }
    for (const P of [...players.values()]) if (P.uid === uid && P.link.far && link.far) drop(P, 'again');      // тот же игрок вернулся после обрыва: старое соединение уже мёртвое
    if (players.size >= MAX) return no('full'); let n = 1; while (players.has(n)) n++;
    let name = text(hello.name, 16) || 'Гонщик ' + n; const base = name; for (let k = 2; [...players.values()].some(P => P.name === name); k++) name = base + ' ' + k;
    const back = gone.get(uid), P = { id: n, uid, name, look: looks(hello.look), total: back?.total || 0, best: back?.best || 0, skin: '', fresh: false, inked: -1e9, talk: 0, said: 0, token: crypto.randomInt(0x100000000), seen: now(), link }; gone.delete(uid); players.set(n, P);
    link.send('welcome', { id: n, token: P.token, now: now(), key: id, world: info, host: !link.far, race, total: P.total, best: P.best, players: [...players.values()].map(card), things: [...things.values()], port });
    for (const O of players.values()) if (O !== P && O.skin) link.send('skin', { id: O.id, skin: O.skin });
    all('join', card(P), P); if (race.state === 'wait' && players.size > 1) start(); return P;
  }
  function drop(P, why) {
    if (players.get(P.id) !== P) return; players.delete(P.id); gone.set(P.uid, { name: P.name, total: P.total, best: P.best }); P.link.close('end', { why }); all('leave', { id: P.id, why });
  }
  // Что игрок может попросить. Последние три — только хозяин
  const wish = {
    look(P, d) { P.look = looks(d); all('look', { id: P.id, look: P.look }, P); },
    skin(P, d) { P.skin = film(d.skin); P.fresh = true; },
    // сообщение видят все, и сам автор тоже: так порядок у всех одинаковый. Больше пяти подряд — подождите секунду-другую
    chat(P, d) { const s = text(d.text, 140), t = now(); if (!s) return; P.talk = Math.max(0, P.talk - (t - P.said) / 1200); P.said = t; if (P.talk > 5) return; P.talk++; all('chat', { id: P.id, text: s }); },
    score(P, d) { if (d.n !== race.n || race.state === 'done') return; P.total = whole(d.total); P.best = whole(d.best); all('score', { id: P.id, total: P.total, best: P.best }, P); },
    // предмет замер: запоминаем место для тех, кто зайдёт позже. Из двух касаний главнее позднее, при равенстве — игрок с меньшим номером
    thing(P, d) { if (!Number.isInteger(d.i) || d.i < 0 || d.i > 999 || !Number.isFinite(d.c) || d.c < race.t0 || d.c > now() + 5000 || !nums(d.p, 3) || !nums(d.q, 4)) return; const o = things.get(d.i); if (o && (o.c > d.c || o.c === d.c && o.by < P.id)) return; const r = { i: d.i, c: d.c, by: P.id, p: d.p, q: d.q }; things.set(d.i, r); all('thing', r, P); },
    bye(P) { drop(P, 'left'); },
    world(P, d) { if (P.link.far) return; const { len } = info; Object.assign(info, rules(info, d)); all('world', info); if (info.len === len) return; if (!info.len || players.size > 1) start(info.len ? READY : 0); else { race = { ...race, state: 'wait', t0: 0, t1: 0 }; next = 0; all('race', race); } },
    start(P) { if (!P.link.far) start(); },
    kick(P, d) { const O = players.get(d.id); if (!P.link.far && O && O !== P) { banned.add(O.uid); drop(O, 'kick'); } },
  };
  const hear = (P, type, d) => { P.seen = now(); if (Object.hasOwn(wish, type) && d && typeof d === 'object') wish[type](P, d); };
  // Двоичный пакет: 0 — «который час» (отвечаем тем же путём), остальное рассылаем всем как есть
  function cast(P, body, reply) {
    P.seen = now(); if (!body.length || body.length > 1300) return;
    if (body[0] === 0) { if (body.length !== 9) return; const b = Buffer.alloc(17); b.set(body); b.writeDoubleLE(now(), 9); reply(b); return; }
    for (const O of players.values()) if (O !== P) O.link.raw(P.id, body);
  }

  function visit(sock) {                                     // кто-то подключился по TCP
    let P = null, way = null, at = -1e9; const addr = (sock.remoteAddress || '').replace(/^::ffff:/, ''), put = b => { if (!sock.destroyed) sock.write(b); };
    const link = {
      far: true, addr, send: (type, data) => put(letter(type, data)),
      raw(from, body) { if (way && now() - at < 3000) udp.send(pack(from, P.token, body), way.port, way.address); else if (sock.writableLength < 65536) put(frame(1, Buffer.concat([Buffer.from([from]), body]))); },      // UDP молчит — идём через TCP
      close(type, data) { put(letter(type, data)); sock.end(); setTimeout(() => sock.destroy(), 700); },
      heard(r) { way = r; at = now(); },
    };
    const late = setTimeout(() => { if (!P) sock.destroy(); }, 5000);
    sock.setNoDelay(true); sock.on('error', () => {}); sock.on('close', () => { clearTimeout(late); if (P) drop(P, 'lost'); });
    reader(sock, (type, d) => {
      if (P) { if (players.get(P.id) !== P) return; if (type) hear(P, type, d); else cast(P, d, b => put(frame(1, Buffer.concat([Buffer.from([0]), b])))); }
      else if (type === 'hello' && d && typeof d === 'object') { P = enter(d, link); if (!P) sock.pause(); } else sock.destroy();
    });
  }
  function datagram(b, r) {
    if (b[0] === ASK && b.length === ASK_SIZE) {             // ответ никогда не длиннее вопроса: через нас нельзя «усилить» чужую атаку
      const a = Buffer.concat([Buffer.from([ANSWER]), b.subarray(2, 6), Buffer.from(JSON.stringify({ id, name: info.name, host: players.get(1)?.name, n: players.size, max: MAX, proto: PROTO, version, time: info.time, rain: info.rain, len: info.len }))]); if (a.length <= b.length) udp.send(a, r.port, r.address); return;
    }
    if (b[0] !== DATA || b.length < 7) return; const P = players.get(b[1]); if (!P?.link.far || P.link.addr !== r.address || P.token !== b.readUInt32LE(2)) return;
    P.link.heard(r); cast(P, b.subarray(6), a => udp.send(pack(0, P.token, a), r.port, r.address));
  }

  for (let k = 0; ; k++) {                                   // порт может быть занят другой программой или вторым окном игры
    tcp = net.createServer(visit); tcp.maxConnections = 24; udp = dgram.createSocket('udp4');
    try { await listen(tcp, PORT + k); await bind(udp, PORT + k); port = PORT + k; break; } catch (e) { tcp.close(); try { udp.close(); } catch { /* не успел открыться */ } if (k + 1 >= PORTS) throw e; }
  }
  tcp.on('error', () => {}); udp.on('error', () => {}); udp.on('message', datagram); const timer = setInterval(tick, 200);
  const host = enter(me, { far: false, send: emit, raw: (from, body) => emit('pkt', { from, body }), close() {} });
  return {
    send: (type, d) => hear(host, type, d), pkt: body => cast(host, body, b => emit('pkt', { from: 0, body: b })), port,
    close() { if (closed) return; closed = true; clearInterval(timer); for (const P of players.values()) if (P.link.far) P.link.close('end', { why: 'closed' }); tcp.close(); setTimeout(() => udp.close(), 100); },
  };
}

// ---------------- вход в чужой мир ----------------
function joinWorld({ host, port = PORT, me, version }, emit) {
  let udp = null, token = 0, id = 0, at = -1e9, seen = wall(), over = false, ready = false; const sock = net.connect({ host, port }), put = b => { if (!sock.destroyed) sock.write(b); };
  // Конец связи сообщаем один раз и всегда с причиной
  function end(type, data) { if (over) return; over = true; clearInterval(timer); clearTimeout(late); if (udp) udp.close(); sock.destroy(); emit(type, data); }
  const late = setTimeout(() => end('no', { why: 'silent' }), 7000), timer = setInterval(() => { if (ready && wall() - seen > LOST) end('end', { why: 'lost' }); }, 500);
  sock.setNoDelay(true); sock.on('connect', () => put(letter('hello', { ...me, proto: PROTO, version })));
  sock.on('error', e => end(ready ? 'end' : 'no', { why: ready ? 'lost' : e.code === 'ECONNREFUSED' ? 'nobody' : e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' ? 'address' : 'silent' }));
  sock.on('close', () => end(ready ? 'end' : 'no', { why: ready ? 'lost' : 'nobody' }));
  reader(sock, (type, d) => {
    seen = wall(); if (over) return; if (!type) { if (d.length > 1) emit('pkt', { from: d[0], body: d.subarray(1) }); return; }
    if (type === 'no' || type === 'end') { end(type, d); return; }
    if (type === 'welcome') {
      ready = true; clearTimeout(late); ({ id, token } = d); udp = dgram.createSocket('udp4'); udp.on('error', () => {}); udp.connect(port, sock.remoteAddress);      // connect: ядро само отбросит пакеты не от хозяина мира
      udp.on('message', b => { if (b[0] === DATA && b.length > 6 && b.readUInt32LE(2) === token) { at = seen = wall(); emit('pkt', { from: b[1], body: b.subarray(6) }); } });
    }
    emit(type, d);
  });
  return {
    send: (type, d) => put(letter(type, d)),
    pkt(body) {
      if (!udp || over) return; const alive = wall() - at < 3000, probe = body[0] === 0; if (alive || probe) try { udp.send(pack(id, token, body), () => {}); } catch { /* сокет ещё не готов */ }
      if (!alive && sock.writableLength < 65536) put(frame(1, body));      // UDP не проходит — машины едут через TCP, а вопросами «который час» продолжаем пробовать
    },
    close() { if (over) return; over = true; clearInterval(timer); clearTimeout(late); if (udp) udp.close(); put(letter('bye', {})); sock.end(); setTimeout(() => sock.destroy(), 500); },
  };
}

// ---------------- поиск миров ----------------
// Спрашиваем «кто здесь?» в каждой сети компьютера и отдельно по знакомым адресам. Свой сокет на каждую сеть: так вопрос точно уйдёт в неё
function seek(known, emit) {
  const socks = new Map(), asked = new Map();
  const hear = (b, r) => {
    if (b[0] !== ANSWER || b.length > ASK_SIZE) return; const t = asked.get(b.readUInt32LE(1)); if (t === undefined) return; let w; try { w = JSON.parse(b.toString('utf8', 5)); } catch { return; }
    if (w && typeof w.id === 'string') emit('found', { id: w.id.slice(0, 20), name: text(w.name, 28) || 'Мир', host: text(w.host, 16), n: whole(w.n), max: whole(w.max), same: w.proto === PROTO, version: text(w.version, 12), time: text(w.time, 8), rain: w.rain === true, len: whole(w.len), addr: r.address, port: r.port, ping: Math.round(wall() - t) });
  };
  const from = addr => { let s = socks.get(addr); if (!s) { s = dgram.createSocket('udp4'); socks.set(addr, s); s.on('message', hear); s.on('error', () => { try { s.close(); } catch { /* уже закрыт */ } if (socks.get(addr) === s) socks.delete(addr); }); s.bind({ address: addr, port: 0 }, () => { try { s.setBroadcast(true); s.ready = true; ask(s, addr); } catch { /* сеть пропала */ } }); } return s; };
  const post = (s, to) => { if (!s.ready) return; const q = crypto.randomInt(0x100000000), b = Buffer.alloc(ASK_SIZE); b[0] = ASK; b.writeUInt32LE(q, 2); asked.set(q, wall()); for (let k = 0; k < PORTS; k++) s.send(b, PORT + k, to, () => {}); };
  const ask = (s, addr) => { if (addr !== '0.0.0.0') { post(s, addresses().find(a => a.addr === addr)?.all || addr); return; } post(s, '127.0.0.1'); for (const a of known) if (net.isIPv4(a)) post(s, a); };      // 127.0.0.1 — вторая копия игры на этом же компьютере
  const round = () => { for (const [q, t] of asked) if (wall() - t > 4000) asked.delete(q); for (const addr of ['0.0.0.0', ...(BIND === '0.0.0.0' ? addresses().map(a => a.addr) : [])]) { const s = from(addr); if (s.ready) ask(s, addr); } };
  round(); const timer = setInterval(round, 1300); return { stop() { clearInterval(timer); for (const s of socks.values()) try { s.close(); } catch { /* уже закрыт */ } socks.clear(); } };
}

module.exports = { openWorld, joinWorld, seek, addresses, PROTO, PORT };
