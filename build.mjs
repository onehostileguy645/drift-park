// npm run build   — собирает игру: dist/Drift Park-win32-x64/Drift Park.exe
// npm run release — ещё и папку release: установщик одним файлом, обновление для тех, у кого игра уже есть, и описание версии. На GitHub это
//                   делает сам GitHub, когда получает код с новой версией (.github/workflows/release.yml). Подробнее — в tools/README.md
import { packager } from '@electron/packager';
import { createPackage } from '@electron/asar';
import { NtExecutable, NtExecutableResource } from 'resedit';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const root = import.meta.dirname, text = f => fs.readFileSync(path.join(root, f), 'utf8'), json = f => JSON.parse(text(f)), sha = b => crypto.createHash('sha256').update(b).digest('hex');
const pkg = json('package.json'), { version } = pkg, electron = json('node_modules/electron/package.json').version, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-park-'));
const home = `https://github.com/${process.env.GITHUB_REPOSITORY || pkg.repository.replace('github:', '')}/`;      // отсюда игра берёт обновления, а установщик — игру

// Из библиотек берём только те файлы, которые игра действительно подключает: идём по import от страницы. Так обновление весит в разы меньше
const maps = Object.entries(JSON.parse(text('index.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports), files = new Set(['index.html', 'main.js', 'preload.js', 'lan.js', 'update.js', 'whatsnew.json', 'node_modules/three/LICENSE', 'node_modules/cannon-es/LICENSE']);
function take(name, from) {
  const m = maps.find(([k]) => k.endsWith('/') ? name.startsWith(k) : name === k), file = path.posix.normalize(m ? m[1] + name.slice(m[0].length) : path.posix.join(path.posix.dirname(from), name)); if (files.has(file)) return;
  if (!fs.existsSync(path.join(root, file))) throw new Error(`${from} подключает ${name}, а такого файла нет`); files.add(file); for (const [, , next] of text(file).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"\n]+)\1/g)) take(next, file);
}
for (const [, src] of text('index.html').matchAll(/<script type="module" src="([^"]+)"/g)) take('./' + src.replace(/^\.?\//, ''), 'index.html');

// Игра одним файлом. Рядом с ней потом лягут обновления, а выбирает самую новую версию загрузчик tools/loader
const stage = path.join(tmp, 'stage'), game = path.join(tmp, 'game'), asar = path.join(game, version + '.asar'); fs.mkdirSync(game);
for (const f of files) { const to = path.join(stage, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(root, f), to); }
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version, main: pkg.main, site: home, type: 'commonjs' }, null, 2)); await createPackage(stage, asar);
const [out] = await packager({ dir: path.join(root, 'tools/loader'), name: pkg.productName, platform: 'win32', arch: 'x64', out: 'dist', overwrite: true, prune: false, asar: false, electronVersion: electron, appVersion: version, icon: path.join(root, 'icon.ico'), win32metadata: { CompanyName: pkg.productName }, extraResource: [game] });
console.log(`Готово: ${out} — версия ${version}, файлов игры ${files.size}, ${(fs.statSync(asar).size / 1e6).toFixed(1)} МБ`);

if (process.argv.includes('release')) {
  const dir = path.resolve('release'), put = (f, data) => fs.writeFileSync(path.join(dir, f), data), notes = json('whatsnew.json').find(v => v.version === version)?.notes; if (!notes?.length) throw new Error(`в whatsnew.json нет версии ${version}: напишите, что в ней нового`);
  fs.mkdirSync(dir, { recursive: true }); for (const f of fs.readdirSync(dir)) if (/^(drift-park.*\.(gz|exe|json)|notes\.md)$/.test(f)) fs.rmSync(path.join(dir, f));
  // Electron установщик берёт с официального адреса. Контрольная сумма лежит в самом пакете electron, поэтому подменённый файл не пройдёт
  const name = `electron-v${electron}-win32-x64.zip`, url = `https://github.com/electron/electron/releases/download/v${electron}/${name}`, size = +(await fetch(url, { method: 'HEAD' })).headers.get('content-length'); if (!(size > 5e7)) throw new Error('не удалось узнать размер Electron');
  const gz = zlib.gzipSync(fs.readFileSync(asar), { level: 9 }), file = `drift-park-${version}.asar.gz`; put(file, gz); put('drift-park.json', JSON.stringify({ version, file, sha256: sha(gz), size: gz.length, electron, runtime: { url, sha256: json('node_modules/electron/checksums.json')[name], size }, notes }, null, 2));
  put('notes.md', `${notes.map(s => '- ' + s).join('\n')}\n\n**Поставить игру:** скачайте \`drift-park-setup.exe\` и откройте его. **Игра уже стоит:** она предложит обновиться сама.\n`);
  // Установщику нужны загрузчик, адрес игры на GitHub, картинка и «лицо» программы: значок и название из уже собранного exe
  const res = NtExecutableResource.from(NtExecutable.from(fs.readFileSync(path.join(out, 'Drift Park.exe')), { ignoreCert: true })).entries.filter(e => [3, 14, 16].includes(e.type)), n = v => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
  fs.writeFileSync(path.join(tmp, 'look.bin'), Buffer.concat([n(res.length), ...res.flatMap(e => [n(e.type), n(e.id), n(e.lang), n(e.bin.byteLength), Buffer.from(e.bin)])])); fs.writeFileSync(path.join(tmp, 'site.txt'), home); const give = (f, as) => `/resource:${f},${as}`, setup = path.join(root, 'tools/setup');
  execFileSync(path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', '/codepage:65001', '/utf8output', '/warnaserror+', `/out:${path.join(dir, 'drift-park-setup.exe')}`, `/win32icon:${path.join(root, 'icon.ico')}`, `/win32manifest:${path.join(setup, 'app.manifest')}`,
    ...['System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.IO.Compression', 'System.IO.Compression.FileSystem', 'System.Web.Extensions'].map(r => `/reference:${r}.dll`), give(path.join(root, 'tools/loader/start.js'), 'start.js'), give(path.join(root, 'tools/loader/package.json'), 'package.json'), give(path.join(tmp, 'look.bin'), 'look.bin'), give(path.join(tmp, 'site.txt'), 'site.txt'), give(path.join(setup, 'cover.jpg'), 'cover.jpg'), path.join(setup, 'Setup.cs')], { stdio: 'inherit' });
  console.log(`Выпуск готов: ${dir} — установщик ${(fs.statSync(path.join(dir, 'drift-park-setup.exe')).size / 1e3).toFixed(0)} КБ, обновление ${(gz.length / 1e6).toFixed(2)} МБ`);
}
fs.rmSync(tmp, { recursive: true, force: true });
