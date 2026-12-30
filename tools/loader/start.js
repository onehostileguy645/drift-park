// start.js — запускается первым: находит самую новую скачанную версию игры и передаёт ей управление.
// Перед запуском записывает, что пробует эту версию, а игра стирает запись, когда дошла до меню. Осталась запись — значит, версия
// не запустилась, и в следующий раз берётся прежняя: неудачное обновление не оставит человека без игры
const { app } = require('electron'), path = require('path');
let fs; try { fs = require('original-fs'); } catch { fs = require('fs'); }        // обычный fs в Electron принимает файлы .asar за папки

const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const note = path.join(app.getPath('userData'), 'update.json'), dirs = [path.join(process.resourcesPath, 'game'), path.join(app.getPath('userData'), 'game')];
const read = () => { try { return JSON.parse(fs.readFileSync(note, 'utf8')) || {}; } catch { return {}; } };
const write = s => { try { fs.mkdirSync(path.dirname(note), { recursive: true }); fs.writeFileSync(note, JSON.stringify(s)); } catch { /* не записалось — просто не запомним */ } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

const found = dirs.flatMap(d => { try { return fs.readdirSync(d).filter(f => /^\d+\.\d+\.\d+\.asar$/.test(f)).map(f => ({ version: f.slice(0, -5), file: path.join(d, f) })); } catch { return []; } }).sort((a, b) => newer(b.version, a.version));
const s = read(), bad = new Set(Array.isArray(s.bad) ? s.bad : []); if (s.trying && !(s.pid !== process.pid && alive(s.pid))) bad.add(s.trying);      // вторая копия игры, открытая рядом, — не неудача
const pick = found.find(v => !bad.has(v.version)) || found[0];

if (!pick) { const { dialog } = require('electron'); dialog.showErrorBox('Drift Park', 'Файлы игры не найдены. Установите игру заново.'); app.exit(1); }
else {
  const failed = found.find(v => bad.has(v.version) && newer(v.version, pick.version) > 0)?.version || null; write({ trying: pick.version, pid: process.pid, bad: [...bad] });
  // done — игра дошла до меню или её спокойно закрыли раньше: запись стираем
  // fresh — файл этой версии скачали заново: прошлая неудача больше не считается
  // fail — страница игры сломалась при запуске; spare — есть ли к чему вернуться
  globalThis.launcher = {
    failed, dirs, spare: found.some(v => v !== pick && !bad.has(v.version)), fail() { write({ bad: [...bad, pick.version] }); }, done() { const now = read(); if (now.trying && now.pid !== process.pid) return; write({ bad: (now.bad || []).filter(v => v !== pick.version) }); },
    fresh(version) { const now = read(); write({ ...now, bad: (now.bad || []).filter(v => v !== version) }); },
  };
  try { require(path.join(pick.file, 'main.js')); } catch (e) {        // код версии не загрузился вовсе: сразу перезапускаемся с прежней, если она есть
    if (!globalThis.launcher.spare) throw e; globalThis.launcher.fail(); app.relaunch(); app.exit(1);
  }
}
