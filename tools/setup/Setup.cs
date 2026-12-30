// drift-park-setup.exe — вся игра одним маленьким файлом, который можно переслать другу. Узнаёт на GitHub самую новую версию, скачивает
// Electron (с его официального адреса) и саму игру, сверяет SHA-256, ставит всё в папку пользователя без прав администратора и делает ярлыки.
// Этот же файл потом удаляет игру и ставит большие обновления. Собирается встроенным в Windows компилятором C# (поэтому язык здесь старый, C# 5): npm run release
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Установка Drift Park")]
[assembly: AssemblyProduct("Drift Park")]
[assembly: AssemblyVersion("1.0.0.0")]

// Окно закрыли посреди работы
class Stopped : Exception { }
// Ошибка, текст которой написан для человека
class Trouble : Exception { public Trouble(string text) : base(text) { } }

// Что сайт говорит о самой новой версии (drift-park.json)
class Release
{
    public string Version, File, Sha, Electron, RuntimeSha;
    public long Size, RuntimeSize;
    public Uri Runtime;
}

static class Setup
{
    public const string Name = "Drift Park", Exe = "Drift Park.exe";
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Name;
    const long Room = 700L * 1000 * 1000;                    // столько места нужно на диске на время установки

    public static string Dir;
    static Uri site;
    static bool links = true;
    static int patience;                                     // сколько раз по четверти секунды ждать, пока игра закроется

    [STAThread]
    static int Main(string[] args)
    {
        Func<string, string> value = delegate (string k) { string a = args.FirstOrDefault(x => x.StartsWith("/" + k + "=")); return a == null ? null : a.Substring(k.Length + 2); };
        bool silent = args.Contains("/silent"), remove = args.Contains("/uninstall"), update = args.Contains("/update");      // /update передаёт сама игра: ставить сразу и открыть её снова
        site = new Uri(value("site") ?? new StreamReader(Res("site.txt")).ReadToEnd().Trim());
        links = !args.Contains("/nolinks"); if (update) patience = 80;
        Dir = Path.GetFullPath(value("dir") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name)).TrimEnd('\\');
        Directory.SetCurrentDirectory(Path.GetTempPath());      // папку, которая у кого-то рабочая, Windows заменить не даст, а игра передаёт нам свою
        try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)(3072 | 12288); } catch (NotSupportedException) { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; }        // TLS 1.2 и 1.3

        // Удаляет игру копия этого файла из временной папки: изнутри своей папки программа её стереть не может
        string me = Application.ExecutablePath, home = Path.GetDirectoryName(me);
        if (remove && value("dir") == null && IsGame(home)) Dir = home;         // игру ставили не в обычную папку: удаляем ту, в которой лежим
        if (remove && me.StartsWith(Dir + "\\", StringComparison.OrdinalIgnoreCase))
        {
            string copy = Path.Combine(Path.GetTempPath(), "drift-park-uninstall.exe");
            File.Copy(me, copy, true);
            Process.Start(new ProcessStartInfo(copy, "/uninstall \"/dir=" + Dir + "\"" + (silent ? " /silent" : "") + (links ? "" : " /nolinks")) { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
            return 0;
        }

        // Без окна: для проверок и для тех, кто ставит игру командой
        if (silent)
        {
            var to = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
            try
            {
                string last = "";
                Action<string, double> say = delegate (string t, double p) { t = Regex.Replace(t, @"\d+ из ", ""); if (t != last) to.WriteLine(last = t); };
                if (remove) Remove(args.Contains("/all")); else { Release r = Ask(); Install(r, false, say, delegate { return false; }); }
                return 0;
            }
            catch (Exception e) { to.WriteLine("Ошибка: " + Explain(e)); return 1; }
        }
        try { SetProcessDPIAware(); } catch (Exception) { }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Window(remove, update));
        return 0;
    }

    public static Stream Res(string name) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(name); }

    // ---------------- сайт ----------------
    // Файл релиза: без номера версии — постоянная ссылка на самый новый, с номером — на файл именно этой версии
    static Uri At(string file, string version) { return new Uri(site, version == null ? "releases/latest/download/" + file : "releases/download/v" + version + "/" + file); }
    static HttpWebRequest Request(Uri from)
    {
        Safe(from);
        var q = (HttpWebRequest)WebRequest.Create(from);
        q.UserAgent = "drift-park-setup"; q.Timeout = 20000; q.ReadWriteTimeout = 30000;
        return q;
    }
    static void Safe(Uri from) { if (from.Scheme != "https" && !(from.Scheme == "http" && from.Host == "127.0.0.1")) throw new Trouble("Адрес сайта не https."); }        // http — только для проверок на своём компьютере

    public static Release Ask()
    {
        string text;
        HttpWebRequest q = Request(At("drift-park.json", null));
        q.Headers[HttpRequestHeader.CacheControl] = "no-cache";
        using (var a = q.GetResponse()) { Safe(a.ResponseUri); using (var s = new StreamReader(a.GetResponseStream(), Encoding.UTF8)) text = s.ReadToEnd(); }      // GitHub переадресует на свой склад файлов
        try
        {
            var d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(text);
            var run = (Dictionary<string, object>)d["runtime"];
            var r = new Release
            {
                Version = (string)d["version"], File = (string)d["file"], Sha = (string)d["sha256"], Size = Convert.ToInt64(d["size"]), Electron = (string)d["electron"],
                Runtime = new Uri((string)run["url"]), RuntimeSha = (string)run["sha256"], RuntimeSize = Convert.ToInt64(run["size"]),
            };
            if (Regex.IsMatch(r.Version, @"^\d{1,4}\.\d{1,4}\.\d{1,4}$") && Regex.IsMatch(r.File, @"^[\w.-]+\.asar\.gz$") && Regex.IsMatch(r.Sha + r.RuntimeSha, "^[0-9a-f]{128}$") && r.Size > 0 && r.Size < 200e6 && r.RuntimeSize > 0 && r.RuntimeSize < 600e6) return r;
        }
        catch (Exception) { /* ниже — понятный текст */ }
        throw new Trouble("Описание версии на сайте испорчено. Попробуйте позже.");
    }

    // Скачать файл целиком. Оборвалась связь — продолжаем с того же места, и так пока дело движется
    static void Load(Uri from, string to, long size, string sha, Action<long> got, Func<bool> stop)
    {
        for (int idle = 0, spoiled = 0; ;)
        {
            long have = File.Exists(to) ? new FileInfo(to).Length : 0;
            if (have >= size)
            {
                if (have == size && Hash(to) == sha) return;
                File.Delete(to); have = 0;
                if (++spoiled > 2) throw new Trouble("Файл приходит повреждённым. Попробуйте позже или с другим интернетом.");
            }
            try { Part(from, to, have, size, got, stop); }
            catch (WebException e)
            {
                var a = e.Response as HttpWebResponse; int code = a == null ? 0 : (int)a.StatusCode;
                if (code == 416) File.Delete(to); else if (code >= 400 && code < 500 && code != 408 && code != 429) throw new Trouble("На " + from.Host + " нет нужного файла (ответ " + code + "). Попробуйте позже.");
                if (idle >= 5) throw;
            }
            catch (IOException e) { if ((e.HResult & 0xFFFF) == 112 || idle >= 5) throw; }        // 112 — на диске кончилось место
            long now = File.Exists(to) ? new FileInfo(to).Length : 0;
            if (now >= size) continue;
            idle = now > have ? 0 : idle + 1;
            for (int i = 0; i < 10 * idle; i++) { if (stop()) throw new Stopped(); Thread.Sleep(150); }
        }
    }

    static void Part(Uri from, string to, long have, long size, Action<long> got, Func<bool> stop)
    {
        HttpWebRequest q = Request(from);
        if (have > 0) q.AddRange(have);
        using (var a = (HttpWebResponse)q.GetResponse())
        {
            Safe(a.ResponseUri); if (a.StatusCode != HttpStatusCode.OK && a.StatusCode != HttpStatusCode.PartialContent) throw new Trouble("Сайт ответил " + (int)a.StatusCode + ". Попробуйте позже.");
            if (a.StatusCode == HttpStatusCode.OK) have = 0;
            using (var s = a.GetResponseStream()) using (var f = new FileStream(to, have > 0 ? FileMode.Append : FileMode.Create))
            {
                var b = new byte[128 * 1024]; int n;
                while (have < size && (n = s.Read(b, 0, b.Length)) > 0) { if (stop()) throw new Stopped(); f.Write(b, 0, n); have += n; got(have); }
            }
        }
    }

    static string Hash(string file) { using (var s = File.OpenRead(file)) using (var h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(s)).Replace("-", "").ToLowerInvariant(); }

    // ---------------- установка ----------------
    public static string Have()                              // какая версия игры уже стоит
    {
        string games = Path.Combine(Dir, "resources", "game");
        if (!IsGame(Dir) || !Directory.Exists(games)) return null;
        return Directory.GetFiles(games, "*.asar").Select(f => Path.GetFileNameWithoutExtension(f)).Where(v => Regex.IsMatch(v, @"^\d+\.\d+\.\d+$")).OrderBy(v => new Version(v)).LastOrDefault();
    }
    static bool IsGame(string dir) { return File.Exists(Path.Combine(dir, Exe)) && File.Exists(Path.Combine(dir, "resources", "app", "start.js")); }
    // Папка занята чем-то чужим: установка заменяет её целиком, поэтому в такую не ставим. Повреждённую установку игры узнаём по остаткам
    static bool Taken() { return Directory.Exists(Dir) && Directory.EnumerateFileSystemEntries(Dir).Any() && !File.Exists(Path.Combine(Dir, Exe)) && !File.Exists(Path.Combine(Dir, "uninstall.exe")) && !Directory.Exists(Path.Combine(Dir, "resources", "game")); }
    // Тот же Electron уже стоит — качать его второй раз незачем
    public static bool SameRuntime(Release r) { string f = Path.Combine(Dir, "version"); return IsGame(Dir) && File.Exists(f) && File.ReadAllText(f).Trim().TrimStart('v') == r.Electron; }

    static void Closed()
    {
        string exe = Path.Combine(Dir, Exe);
        for (int i = 0; File.Exists(exe); i++)
        {
            try { using (File.Open(exe, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } return; }
            catch (IOException) { if (i >= patience) throw new Trouble("Drift Park сейчас открыт. Закройте игру и нажмите «Ещё раз»."); }
            Thread.Sleep(250);
        }
    }

    // whole — ставить заново целиком, даже если Electron уже есть. say(что происходит, доля от 0 до 1)
    public static void Install(Release r, bool whole, Action<string, double> say, Func<bool> stop)
    {
        Closed();
        bool light = !whole && SameRuntime(r);
        string temp = Path.Combine(Path.GetTempPath(), "drift-park-setup"), pack = Path.Combine(temp, r.File), zip = Path.Combine(temp, r.RuntimeSha.Substring(0, 12) + ".zip"), fresh = light ? Dir : Dir + ".setup-new", old = Dir + ".setup-old";
        if (Taken()) throw new Trouble("В папке " + Dir + " лежат другие файлы. Выберите для игры пустую папку.");
        if (!light && new DriveInfo(Path.GetPathRoot(Dir)).AvailableFreeSpace < Room) throw new Trouble("На диске " + Path.GetPathRoot(Dir) + " мало места: нужно 700 МБ.");
        Directory.CreateDirectory(temp);

        long all = r.Size + (light ? 0 : r.RuntimeSize), before = 0; var clock = Stopwatch.StartNew(); long first = -1; int shown = -1;
        Action<long> got = delegate (long n)
        {
            long sum = before + n; if (first < 0) first = sum;
            double sec = clock.Elapsed.TotalSeconds, speed = sec > 4 ? (sum - first) / sec : 0; string left = "";
            if (speed > 0)
            {
                double min = (all - sum) / speed / 60; if (shown < 0 || Math.Abs(min - shown) > 0.6) shown = (int)Math.Round(min);      // с запасом: на границе двух минут подпись не должна мигать
                left = shown < 1 ? ", осталось меньше минуты" : ", осталось около " + shown + " мин";
            }
            say("Скачиваю: " + sum / 1000000 + " из " + Math.Max(1, all / 1000000) + " МБ" + left, (light ? 0.9 : 0.75) * sum / all);
        };
        Load(At(r.File, r.Version), pack, r.Size, r.Sha, got, stop); before = r.Size;
        if (!light)
        {
            Load(r.Runtime, zip, r.RuntimeSize, r.RuntimeSha, got, stop);
            if (Directory.Exists(fresh)) Directory.Delete(fresh, true);
            Unpack(zip, fresh, delegate (double p) { say("Распаковываю…", 0.75 + 0.2 * p); }, stop);
            say("Распаковываю…", 0.95); Dress(Path.Combine(fresh, Exe));
        }
        say("Заканчиваю…", 0.97);
        Directory.CreateDirectory(Path.Combine(fresh, "resources", "app")); Directory.CreateDirectory(Path.Combine(fresh, "resources", "game"));
        foreach (string f in new[] { "start.js", "package.json" }) Put(Res(f), Path.Combine(fresh, "resources", "app", f));
        using (var gz = new GZipStream(File.OpenRead(pack), CompressionMode.Decompress)) Put(gz, Path.Combine(fresh, "resources", "game", r.Version + ".asar"));
        if (!string.Equals(Application.ExecutablePath, Path.Combine(fresh, "uninstall.exe"), StringComparison.OrdinalIgnoreCase)) File.Copy(Application.ExecutablePath, Path.Combine(fresh, "uninstall.exe"), true);
        if (!light)                                          // меняем папки местами, только когда новая готова целиком
        {
            Closed(); if (Directory.Exists(old)) Directory.Delete(old, true);
            bool had = Directory.Exists(Dir); if (had) Rename(Dir, old);
            try { Rename(fresh, Dir); } catch (Exception) { if (had) Rename(old, Dir); throw; }
            try { if (had) Directory.Delete(old, true); } catch (Exception) { /* уберётся при следующей установке */ }
        }
        Forget(); if (links) { foreach (string f in Links()) Link(f); List(r.Version); }
        try { Directory.Delete(temp, true); } catch (IOException) { /* временные файлы Windows уберёт сама */ }
        say("Готово", 1);
    }

    // Сначала рядом, потом под своим именем: оборвётся запись — половины файла не останется
    static void Put(Stream from, string to) { using (from) using (var f = File.Create(to + ".new")) from.CopyTo(f); File.Delete(to); File.Move(to + ".new", to); }

    static void Rename(string from, string to)              // антивирус может ещё проверять новые файлы, поэтому пробуем несколько секунд
    {
        for (int i = 0; ; i++) { try { Directory.Move(from, to); return; } catch (Exception e) { if (i > 25 || !(e is IOException || e is UnauthorizedAccessException)) throw; } Thread.Sleep(300); }
    }

    static void Unpack(string zip, string to, Action<double> part, Func<bool> stop)
    {
        string root = Path.GetFullPath(to) + "\\";
        using (var z = ZipFile.OpenRead(zip))
        {
            double all = z.Entries.Sum(e => e.Length), done = 0;
            foreach (ZipArchiveEntry e in z.Entries)
            {
                if (stop()) throw new Stopped();
                string name = e.FullName.Replace('/', '\\'); done += e.Length;
                if (name.EndsWith("\\") || name == @"resources\default_app.asar" || name.StartsWith(@"locales\") && !Regex.IsMatch(name, @"\\(en-US|ru|uk)\.pak$")) continue;      // чужие языки занимают 45 МБ
                string file = Path.GetFullPath(Path.Combine(to, name == "electron.exe" ? Exe : name));
                if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new Trouble("Архив испорчен.");
                Directory.CreateDirectory(Path.GetDirectoryName(file)); e.ExtractToFile(file, true); part(done / all);
            }
        }
    }

    // Значок и название программы: их видно в панели задач, в диспетчере задач и в вопросе Windows про доступ к сети. Не выйдет — игра всё равно работает
    static void Dress(string exe)
    {
        for (int i = 0; i < 6; i++)
        {
            IntPtr h = BeginUpdateResource(exe, false);
            if (h != IntPtr.Zero)
            {
                bool ok = true;
                using (var r = new BinaryReader(Res("look.bin"))) for (uint n = r.ReadUInt32(); n > 0; n--) { uint type = r.ReadUInt32(), id = r.ReadUInt32(), lang = r.ReadUInt32(), len = r.ReadUInt32(); ok &= UpdateResource(h, (IntPtr)type, (IntPtr)id, (ushort)lang, r.ReadBytes((int)len), len); }
                if (EndUpdateResource(h, !ok) && ok) return;
            }
            Thread.Sleep(500);
        }
    }

    static string[] Links() { return new[] { Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory }.Select(f => Path.Combine(Environment.GetFolderPath(f), Name + ".lnk")).ToArray(); }
    static void Link(string file)
    {
        var l = (IShellLinkW)new ShellLink(); string exe = Path.Combine(Dir, Exe);
        l.SetPath(exe); l.SetWorkingDirectory(Dir); l.SetIconLocation(exe, 0); l.SetDescription("Симулятор дрифта"); ((IPersistFile)l).Save(file, true);
    }
    // Строка в «Приложениях» Windows
    static void List(string version)
    {
        using (var k = Registry.CurrentUser.CreateSubKey(Key))
        {
            string un = Path.Combine(Dir, "uninstall.exe"); long size = new DirectoryInfo(Dir).GetFiles("*", SearchOption.AllDirectories).Sum(f => f.Length);
            k.SetValue("DisplayName", Name); k.SetValue("DisplayVersion", version); k.SetValue("DisplayIcon", Path.Combine(Dir, Exe)); k.SetValue("Publisher", Name); k.SetValue("InstallLocation", Dir);
            k.SetValue("UninstallString", "\"" + un + "\" /uninstall"); k.SetValue("EstimatedSize", (int)(size / 1024), RegistryValueKind.DWord); k.SetValue("NoModify", 1, RegistryValueKind.DWord); k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }

    // Игра хранит настройки и рекорды отдельно, поэтому установка их не трогает
    static string Data() { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), Name); }
    // Свежая установка начинает с чистого листа: прошлые неудачные запуски этой версии больше ни о чём не говорят
    static void Forget() { if (links) try { File.Delete(Path.Combine(Data(), "update.json")); } catch (Exception) { /* файла и не было */ } }

    // ---------------- удаление ----------------
    public static void Remove(bool data)
    {
        if (Directory.Exists(Dir))
        {
            if (!IsGame(Dir)) throw new Trouble("В папке " + Dir + " нет Drift Park, поэтому удалять её не буду.");
            Closed();
            for (int i = 0; ; i++) { try { Directory.Delete(Dir, true); break; } catch (Exception e) { if (i > 15 || !(e is IOException || e is UnauthorizedAccessException)) throw; } Thread.Sleep(300); }
        }
        if (!links) return;
        foreach (string f in Links()) if (File.Exists(f)) File.Delete(f);
        Registry.CurrentUser.DeleteSubKeyTree(Key, false);
        if (data && Directory.Exists(Data())) Directory.Delete(Data(), true);
    }

    public static void Play() { Process.Start(new ProcessStartInfo(Path.Combine(Dir, Exe)) { UseShellExecute = false, WorkingDirectory = Dir }); }

    public static string Explain(Exception e)
    {
        if (e is Trouble) return e.Message;
        var a = e is WebException ? ((WebException)e).Response as HttpWebResponse : null;
        if (a != null) return "Сайт ответил ошибкой " + (int)a.StatusCode + ". Попробуйте позже.";
        if (e is WebException || e is IOException && (e.InnerException is System.Net.Sockets.SocketException || e.HResult == unchecked((int)0x80131620))) return "Нет связи с сайтом. Проверьте интернет и нажмите «Ещё раз»: скачанное не пропадёт.";
        return "Не получилось: " + e.Message;
    }

    // ---------------- Windows ----------------
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr BeginUpdateResource(string file, bool clean);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateResource(IntPtr h, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool EndUpdateResource(IntPtr h, bool discard);

    [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    interface IShellLinkW
    {
        void GetPath(IntPtr file, int max, IntPtr data, uint flags); void GetIDList(out IntPtr list); void SetIDList(IntPtr list);
        void GetDescription(IntPtr text, int max); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetWorkingDirectory(IntPtr dir, int max); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
        void GetArguments(IntPtr args, int max); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey(out short key); void SetHotkey(short key); void GetShowCmd(out int cmd); void SetShowCmd(int cmd);
        void GetIconLocation(IntPtr file, int max, out int icon); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string file, int icon);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string file, uint reserved); void Resolve(IntPtr window, uint flags); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
    }
}

// Окно установщика: картинка из игры, одна строка текста, полоса и одна главная кнопка
class Window : Form
{
    static readonly Color Back = Color.FromArgb(8, 9, 11), Ink = Color.FromArgb(236, 231, 220), Dim = Color.FromArgb(163, 158, 146), Amber = Color.FromArgb(245, 167, 66);
    readonly float k; readonly Image cover = Image.FromStream(Setup.Res("cover.jpg")); readonly Label text = new Label(); readonly Button go = new Button(), no = new Button(); readonly CheckBox tick = new CheckBox(); readonly string face;
    Action act; double part = -1; volatile bool stop; bool busy; readonly bool now;

    int S(double n) { return (int)Math.Round(n * k); }
    Font Type(float px, FontStyle style = FontStyle.Regular) { return new Font(face, px * k, style, GraphicsUnit.Pixel); }

    // now — человек уже нажал «Обновить» в игре: ставим сразу, а потом сами открываем игру
    public Window(bool remove, bool now)
    {
        this.now = now; using (var g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96;
        face = FontFamily.Families.Any(f => f.Name == "Bahnschrift") ? "Bahnschrift" : "Segoe UI";
        Text = remove ? "Удаление Drift Park" : "Установка Drift Park"; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); AutoScaleMode = AutoScaleMode.None;
        FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen; ClientSize = new Size(S(640), S(430)); BackColor = Back; ForeColor = Ink; DoubleBuffered = true;

        text.SetBounds(S(26), S(278), S(588), S(52)); text.Font = Type(16); text.ForeColor = Dim; text.BackColor = Back;
        tick.SetBounds(S(30), S(322), S(580), S(28)); tick.Font = Type(15); tick.ForeColor = Ink; tick.BackColor = Back; tick.Text = "Удалить и настройки, рекорды и открытые декали"; tick.Visible = remove;
        Style(go, Amber, Color.FromArgb(26, 18, 8), 30, 190); Style(no, Back, Ink, 232, 130); go.Visible = no.Visible = false; no.FlatAppearance.BorderSize = 1; no.FlatAppearance.BorderColor = Color.FromArgb(70, 69, 66);
        go.Click += delegate { act(); }; no.Click += delegate { Close(); }; Controls.AddRange(new Control[] { text, tick, go, no }); AcceptButton = go;
        Shown += delegate { if (remove) Ask("Игра удалится с этого компьютера. Ваши скины и фотографии останутся.", "Удалить", Erase, "Отмена"); else Look(); };
    }
    void Style(Button b, Color back, Color ink, int x, int w) { b.SetBounds(S(x), S(362), S(w), S(44)); b.Font = Type(18, FontStyle.Bold); b.FlatStyle = FlatStyle.Flat; b.FlatAppearance.BorderSize = 0; b.BackColor = back; b.ForeColor = ink; b.Cursor = Cursors.Hand; b.UseVisualStyleBackColor = false; }

    // Что написано и что делают кнопки. Пустая подпись — кнопки нет
    void Ask(string t, string yes, Action a, string other) { text.Text = t; act = a; go.Text = yes; go.Visible = yes != ""; no.Text = other; no.Visible = other != ""; if (yes != "") go.Focus(); Invalidate(); }
    void Ui(Action a) { if (IsHandleCreated && !IsDisposed) BeginInvoke(a); }

    void Work(Action job, Action again)
    {
        busy = true; stop = false;
        var t = new Thread(delegate ()
        {
            try { job(); }
            catch (Stopped) { busy = false; Ui(Close); }
            catch (Exception e) { busy = false; string why = Setup.Explain(e); Ui(delegate { part = -1; Ask(why, "Ещё раз", again, "Закрыть"); }); }
        });
        t.SetApartmentState(ApartmentState.STA); t.IsBackground = true; t.Start();
    }

    void Look()
    {
        Ask("Узнаю, какая версия самая новая…", "", null, "");
        Work(delegate
        {
            Release r = Setup.Ask(); string have = Setup.Have(); bool same = have == r.Version, light = !same && Setup.SameRuntime(r); busy = false;
            if (now) { Ui(delegate { Fetch(r, false); }); return; }
            string size = "Нужно скачать " + Math.Max(1, (r.Size + (light ? 0 : r.RuntimeSize)) / 1000000) + " МБ.";
            Ui(delegate { Ask(same ? "Версия " + have + " уже установлена. Если игра не открывается, установите её заново: настройки и рекорды останутся. " + size : have != null ? "Установлена версия " + have + ", вышла " + r.Version + ". " + size + " Настройки и рекорды останутся." : "Версия " + r.Version + ". " + size + " Права администратора не нужны.", same ? "Установить заново" : have != null ? "Обновить" : "Установить", delegate { Fetch(r, same); }, same ? "Закрыть" : ""); });
        }, Look);
    }
    void Fetch(Release r, bool whole)
    {
        Ask("Скачиваю…", "", null, ""); part = 0;
        Work(delegate
        {
            Setup.Install(r, whole, delegate (string t, double p) { Ui(delegate { if (text.Text != t) text.Text = t; part = p; Invalidate(new Rectangle(0, S(330), Width, S(20))); }); }, delegate { return stop; });
            busy = false; if (now) { Setup.Play(); Ui(Close); return; } Ui(delegate { part = -1; Ask("Готово. Ярлык — на рабочем столе и в меню «Пуск». Первый запуск займёт до минуты, а новые версии игра дальше предложит сама.", "Играть", delegate { Setup.Play(); Close(); }, "Закрыть"); });
        }, delegate { Fetch(r, whole); });
    }
    void Erase()
    {
        bool data = tick.Checked; tick.Visible = false; Ask("Удаляю…", "", null, "");
        Work(delegate { Setup.Remove(data); busy = false; Ui(delegate { Ask("Drift Park удалён.", "Закрыть", Close, ""); }); }, Erase);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (busy && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; if (part >= 0 && MessageBox.Show(this, "Прервать установку? Скачанное не пропадёт: в следующий раз она продолжится с этого места.", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes) stop = true; else if (part < 0) e.Cancel = false; }
        base.OnFormClosing(e);
    }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); int on = 1; try { DwmSetWindowAttribute(Handle, 20, ref on, 4); } catch (Exception) { /* старая Windows: заголовок останется светлым */ } }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics; int h = S(256); g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.Half; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit; g.DrawImage(cover, 0, 0, ClientSize.Width, h);
        using (var b = new LinearGradientBrush(new Rectangle(0, h - S(120), ClientSize.Width, S(121)), Color.FromArgb(0, Back), Back, 90f)) g.FillRectangle(b, 0, h - S(119), ClientSize.Width, S(120));
        using (var f = Type(46, FontStyle.Bold)) using (var b = new SolidBrush(Ink)) g.DrawString("Drift Park", f, b, S(19), h - S(66));
        if (part < 0) return; using (var b = new SolidBrush(Color.FromArgb(44, 43, 42))) g.FillRectangle(b, S(30), S(336), S(580), S(6)); using (var b = new SolidBrush(Amber)) g.FillRectangle(b, S(30), S(336), (int)(S(580) * Math.Min(1, part)), S(6));
    }
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int what, ref int value, int size);
}
