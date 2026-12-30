// update.js — обновления с GitHub: узнать, вышла ли новая версия, скачать её, проверить и положить рядом с текущей. Запустит её загрузчик
// (tools/loader/start.js) при следующем старте. Об Electron модуль не знает: чем скачивать, говорит тот, кто вызывает
const path = require('path'), crypto = require('crypto'), zlib = require('zlib'), { pipeline } = require('stream/promises');
let fs; try { fs = require('original-fs'); } catch { fs = require('fs'); }        // обычный fs в Electron принимает файлы .asar за папки

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/, MAX = 200e6, QUIET = 30000;        // самый большой файл, байт; мс тишины, после которых считаем, что связь пропала
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
// Только https. Обычный http годится лишь для проверок на этом же компьютере
function base(site) { const u = new URL(site); if (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === '127.0.0.1')) throw new Error('адрес сайта не https'); return u; }
// Файл релиза. О самой новой версии узнаём по постоянной ссылке, а качаем по ссылке с номером: выйдет следующая, пока качаем, — этот файл никуда не денется.
// GitHub переадресует на свой склад файлов, поэтому подлинность проверяет не адрес, а SHA-256 из описания версии
const at = (site, file, version) => new URL(version ? `releases/download/v${version}/${file}` : 'releases/latest/download/' + file, base(site)).href;

async function check(site, fetch) {
  const r = await fetch(at(site, 'drift-park.json'), { cache: 'no-store', signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('сайт ответил ' + r.status);
  const d = await r.json(); if (!d || !VERSION.test(d.version) || !/^[\w.-]+\.asar\.gz$/.test(d.file) || !/^[0-9a-f]{64}$/.test(d.sha256) || !Number.isInteger(d.size) || d.size < 1 || d.size > MAX || !VERSION.test(d.electron)) throw new Error('описание версии на сайте испорчено');
  return { version: d.version, file: d.file, sha256: d.sha256, size: d.size, electron: d.electron, heavy: Number.isInteger(d.runtime?.size) ? d.runtime.size : 0, notes: (Array.isArray(d.notes) ? d.notes : []).filter(s => typeof s === 'string').slice(0, 14).map(s => s.slice(0, 300)) };
}

// Первая папка из списка, куда можно писать: рядом с игрой, а если она лежит там, где нужны права администратора, — в личной папке
function place(dirs) { for (const d of dirs) try { fs.mkdirSync(d, { recursive: true }); const t = path.join(d, `проба-${process.pid}`); fs.writeFileSync(t, ''); fs.unlinkSync(t); return d; } catch { /* сюда нельзя */ } throw new Error('некуда записать обновление'); }

async function download(site, d, dirs, fetch, progress = () => {}) {
  const dir = place(dirs), stop = new AbortController(), part = path.join(dir, d.version + '.part'), raw = path.join(dir, d.version + '.new'); let timer = setTimeout(() => stop.abort(), QUIET), out = null;
  try {
    const r = await fetch(at(site, d.file, d.version), { cache: 'no-store', signal: stop.signal }); if (!r.ok) throw new Error('сайт ответил ' + r.status);
    const hash = crypto.createHash('sha256'); let got = 0; out = await fs.promises.open(part, 'w');
    for await (const b of r.body) { clearTimeout(timer); timer = setTimeout(() => stop.abort(), QUIET); got += b.length; if (got > d.size) throw new Error('файл на сайте не тот, что обещан'); hash.update(b); await out.write(b); progress(got); }
    await out.close(); out = null; if (got !== d.size || hash.digest('hex') !== d.sha256) throw new Error('файл повреждён при скачивании, попробуйте ещё раз');
    await pipeline(fs.createReadStream(part), zlib.createGunzip(), fs.createWriteStream(raw)); const file = path.join(dir, d.version + '.asar'); fs.rmSync(file, { force: true }); fs.renameSync(raw, file); return file;      // под своим именем файл появляется только целиком
  } catch (e) { throw stop.signal.aborted || /^net::/.test(e.message) ? new Error('связь с сайтом пропала') : /ENOSPC/.test(e.message) ? new Error('на диске не хватило места') : /^Z_/.test(e.code) ? new Error('файл на сайте испорчен') : e; } finally { clearTimeout(timer); await out?.close().catch(() => {}); for (const f of [part, raw]) fs.rmSync(f, { force: true }); }
}

// Новая версия запустилась: прежние больше не нужны. Чего удалить не вышло, удалится в другой раз
function tidy(dirs, version) { for (const d of dirs) { let l = []; try { l = fs.readdirSync(d); } catch { continue; } for (const f of l) { const v = f.replace(/\.(asar|part|new)$/, ''); if (VERSION.test(v) && newer(version, v)) try { fs.rmSync(path.join(d, f), { force: true }); } catch { /* файл занят второй копией игры */ } } } }

module.exports = { check, download, tidy, newer, at };
