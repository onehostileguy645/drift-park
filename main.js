// Electron: открывает игру в собственном окне (без браузера).
const { app, BrowserWindow, protocol, net, Menu, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const { pathToFileURL } = require('url'), { execFile, spawn } = require('child_process');
const lan = require('./lan'), update = require('./update'), { version, site } = require('./package.json');

// Свой протокол app:// — так ES-модули и importmap работают так же, как на сервере
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
app.commandLine.appendSwitch('force_high_performance_gpu');

// Вторая копия игры (например, чтобы проверить свой мир одному) получает отдельную папку: общую базу настроек две копии открыть не могут
for (let n = 2; n < 5 && !app.requestSingleInstanceLock(); n++) app.setPath('userData', path.join(app.getPath('appData'), `${app.getName()} ${n}`));

function createWindow() {
  const win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 960, minHeight: 540,
    title: 'Drift Park', backgroundColor: '#05060a', show: false, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, preload: path.join(__dirname, 'preload.js') },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'F12') win.webContents.toggleDevTools();
  });
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && !alive) broken = true; }); win.webContents.on('render-process-gone', () => { if (!alive) broken = true; });
  win.webContents.on('did-start-loading', offline);            // страницу перезагрузили: старый мир без неё не живёт
  win.on('closed', offline);
  win.loadURL('app://game/index.html');
}

// Игра по сети: страница просит, а сокеты держим здесь (lan.js). Мир и вход в мир — одна и та же «линия» с send, pkt и close
let line = null, search = null, turn = 0;
const hangUp = () => { turn++; line?.close(); line = null; }, hush = () => { search?.stop(); search = null; }, offline = () => { hangUp(); hush(); };      // поиск живёт отдельно: после неудачного входа список миров нужен по-прежнему
ipcMain.on('net', async (e, what, data) => {
  const tell = (type, d) => { if (!e.sender.isDestroyed()) e.sender.send('net', type, d?.body ? { from: d.from, body: Uint8Array.from(d.body) } : d); };       // копия точного размера: иначе с каждым пакетом ехал бы весь буфер сокета
  if (what === 'pkt') { line?.pkt(Buffer.from(data)); return; }
  if (what === 'say') { line?.send(...data); return; }
  if (what === 'seek') { hush(); if (data) search = lan.seek(data, tell); return; }
  if (!['host', 'join', 'leave'].includes(what)) return;
  hangUp(); if (what === 'leave') return;
  const mine = turn, say = (type, d) => { if (mine === turn) tell(type, d); }, order = { ...data, version };   // ответы старой линии после выхода никому не нужны
  if (what === 'join') { line = lan.joinWorld(order, say); return; }
  try { const w = await lan.openWorld(order, say); if (mine === turn) line = w; else w.close(); } catch (err) { say('no', { why: err.code === 'EADDRINUSE' ? 'busy' : 'open', text: String(err.message) }); }
});
ipcMain.handle('addresses', () => lan.addresses());
ipcMain.on('quit', () => app.quit());

// Снимки из фоторежима: страница присылает готовый JPEG, имя и папку выбираем здесь сами
let lastShot = '';
async function photo(req, url) {
  if (url.searchParams.has('show')) { if (lastShot) shell.showItemInFolder(lastShot); return Response.json({ ok: Boolean(lastShot) }); }
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length > 60e6 || data[0] !== 0xff || data[1] !== 0xd8) return new Response('Not a JPEG', { status: 415 });
  const dir = process.env.DRIFT_PHOTOS || path.join(app.getPath('pictures'), 'Drift Park'), d = new Date(), p = (n) => String(n).padStart(2, '0');
  const name = `Drift Park ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.jpg`;
  await fs.mkdir(dir, { recursive: true });
  lastShot = path.join(dir, name);
  await fs.writeFile(lastShot, data);
  return Response.json({ ok: true, name, folder: path.join(path.basename(path.dirname(dir)), path.basename(dir)) });
}

// Скины — обычные файлы в «Документах»: их можно отправить другу или положить в папку чужой. Страница называет только имя, путь собираем здесь
const skins = () => process.env.DRIFT_SKINS || path.join(app.getPath('documents'), 'Drift Park', 'Скины');
const fileName = (s) => { const n = String(s || '').replace(/[<>:"/\\|?*\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).replace(/[. ]+$/, ''); return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n) ? n + '_' : n; };
async function skin(req, url) {
  const dir = skins(), q = url.searchParams, name = fileName(q.get('name') || q.get('drop')), file = path.join(dir, name + '.json'), folder = path.join(path.basename(path.dirname(dir)), path.basename(dir));
  if (req.method === 'POST') {
    await fs.mkdir(dir, { recursive: true }); if (q.has('show')) { shell.openPath(dir); return Response.json({ ok: true }); } if (!name) return Response.json({ ok: false, text: 'у файла нет имени' });
    if (q.has('drop')) { await shell.trashItem(file); return Response.json({ ok: true }); }
    const text = await req.text(); if (text.length > 600000 || JSON.parse(text).kind !== 'skin') return Response.json({ ok: false, text: 'это не скин' });
    if (!q.has('over')) try { await fs.access(file); return Response.json({ ok: false, exists: true }); } catch { /* имя свободно */ }
    await fs.writeFile(file + '.new', text); await fs.rename(file + '.new', file); return Response.json({ ok: true, name, folder });      // сначала рядом: оборвётся запись — старый файл останется целым
  }
  if (name) return new Response(await fs.readFile(file, 'utf8'), { headers: { 'Content-Type': 'application/json' } });
  const list = []; for (const f of (await fs.readdir(dir).catch(() => [])).filter((f) => /\.json$/i.test(f)).slice(0, 200)) try { const p = path.join(dir, f), st = await fs.stat(p); if (st.size > 600000) continue; const o = JSON.parse(await fs.readFile(p, 'utf8')); if (o.kind === 'skin') list.push({ name: f.replace(/\.json$/i, ''), time: st.mtimeMs, pic: String(o.pic || '').slice(0, 60000) }); } catch { /* чужой или испорченный файл просто не показываем */ }
  return Response.json(list.sort((a, b) => b.time - a.time));
}

// Обновления: страница просит, а на GitHub ходит, скачивает и проверяет главный процесс (update.js). launcher есть только у установленной игры:
// его оставляет загрузчик, который выбирал версию. Запущенной из исходников обновлять нечего
const launcher = globalThis.launcher, home = process.env.DRIFT_SITE || site, born = Date.now(), near = path.join(path.dirname(process.execPath), 'uninstall.exe'); let offer = null, alive = false, broken = false, busy = false;
async function news(req, url) {
  const q = url.searchParams, no = (text) => Response.json({ ok: false, text });
  if (req.method !== 'POST') return Response.json({ version, can: Boolean(launcher && home), failed: launcher?.failed || null });
  if (q.has('alive')) { alive = true; launcher?.done(); if (launcher) setTimeout(() => { update.tidy(launcher.dirs, version); listed(); }, 4000); return Response.json({ ok: true }); }
  if (q.has('dead')) { broken = true; if (alive || !launcher?.spare) return no(''); launcher.fail(); setTimeout(() => { app.relaunch(); app.exit(0); }, 1800); return Response.json({ ok: true }); }      // страница не запустилась: возвращаемся к прежней версии сами
  if (q.has('restart')) { app.relaunch(); app.quit(); return Response.json({ ok: true }); }
  if (!launcher || !home) return no('Игра запущена из папки с исходниками, обновлять здесь нечего.');
  // Сменился сам Electron: на ходу его не заменить. Игра закрывается, а установщик, который её ставил и лежит рядом, качает всё и открывает её снова.
  // Он работает из копии, потому что папку игры меняет целиком. Нет его рядом — новый скачает браузер
  if (q.has('setup')) {
    const copy = path.join(app.getPath('temp'), 'drift-park-setup.exe'); try { await fs.copyFile(near, copy); } catch { shell.openExternal(update.at(home, 'drift-park-setup.exe')); return Response.json({ ok: true }); }
    spawn(copy, ['/update', '/dir=' + path.dirname(process.execPath), '/site=' + home], { cwd: app.getPath('temp'), detached: true, stdio: 'ignore' }).unref(); setTimeout(() => app.quit(), 300); return Response.json({ ok: true });
  }
  if (q.has('check')) try { const d = await update.check(home, net.fetch); offer = update.newer(d.version, version) ? d : null; return Response.json({ ok: true, version: d.version, newer: Boolean(offer), big: d.electron !== process.versions.electron, near: await fs.access(near).then(() => true, () => false), size: d.size, heavy: d.heavy, notes: d.notes }); } catch (e) { return no(String(e.message)); }
  if (!q.has('get') || !offer || busy) return no('Скачивать нечего.'); busy = true;
  const put = (c, s) => { try { c.enqueue(new TextEncoder().encode(s + '\n')); } catch { /* страницу закрыли, качать это не мешает */ } };      // ход скачивания — строка с числом байт, в конце ok или ! и причина
  return new Response(new ReadableStream({ async start(c) { try { await update.download(home, offer, launcher.dirs, net.fetch, (n) => put(c, n)); launcher.fresh(offer.version); put(c, 'ok'); } catch (e) { put(c, '! ' + e.message); } busy = false; try { c.close(); } catch { /* уже закрыт */ } } }));
}
// В «Приложениях» Windows рядом с игрой написана версия: после обновления поправляем её, если игра ставилась установщиком
function listed() {
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Drift Park', reg = (args, fn = () => {}) => execFile('reg', args, { windowsHide: true }, (e, out) => fn(e ? '' : String(out)));
  reg(['query', key, '/v', 'InstallLocation'], (out) => { if (out.toLowerCase().includes(path.dirname(process.execPath).toLowerCase())) reg(['add', key, '/v', 'DisplayVersion', '/d', version, '/f']); });
}
// Закрыли, не дождавшись меню: если ошибок не было и ждали недолго, версия ни в чём не виновата. Иначе загрузчик в следующий раз возьмёт прежнюю
app.on('before-quit', () => { if (launcher && !alive && !broken && Date.now() - born < 90000) launcher.done(); });

app.whenReady().then(() => {
  const root = __dirname;
  protocol.handle('app', (req) => {
    const url = new URL(req.url);
    if (req.method === 'POST' && url.pathname === '/photo') return photo(req, url).catch((e) => new Response(String(e), { status: 500 }));
    if (url.pathname === '/update') return news(req, url).catch((e) => new Response(String(e), { status: 500 }));
    if (url.pathname === '/skins') return skin(req, url).catch((e) => new Response(String(e), { status: 500 }));
    const file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(root)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
