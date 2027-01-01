// El instalador y el desinstalador de Vortex Factory. Va en C# porque Windows ya trae todo lo que hace falta para compilarlo y para abrirlo.
// Se instala para quien lo abre, sin pedir permisos de administrador. Solo pone y quita los archivos de su propia lista (archivos.txt): lo que crea quien la usa no se toca.
// Con /silencio no pregunta (para las pruebas): /carpeta=… /sinaccesos y, al quitarla, /datos.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.VisualBasic.FileIO;
using Microsoft.Win32;

[assembly: AssemblyTitle("Vortex Factory")]
[assembly: AssemblyProduct("Vortex Factory")]
[assembly: AssemblyVersion(Datos.Version + ".0")]
static class Comun {
  public const string Nombre = "Vortex Factory", Clave = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\VortexFactory", Lista = "archivos.txt";
  public static readonly string[] Suyas = { "datos", @"beagu\app\medios", @"beagu\app\biblioteca", @"beagu\app\copias", @"beagu\app\inbox", @"beagu\app\exportados", @"beagu\app\musica", @"beagu\app\revision", @"beagu\app\ajustes.json" };
  public static readonly string[] Sobran = { @"beagu\app\herramientas" }; // los programas que se bajó la app: se pueden volver a bajar
  public static string[] Args = new string[0];
  public static bool Tiene(string a) { return Args.Any(x => x.Equals("/" + a, StringComparison.OrdinalIgnoreCase)); }
  public static string Valor(string a) { string p = "/" + a + "="; string x = Args.FirstOrDefault(y => y.StartsWith(p, StringComparison.OrdinalIgnoreCase)); return x == null ? null : x.Substring(p.Length).Trim('"'); }
  public static int Puerto { get { int n; return int.TryParse(Environment.GetEnvironmentVariable("VORTEX_PUERTO"), out n) ? n : 47615; } }
  static string Pide(string ruta, string metodo) {
    try { var r = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + Puerto + ruta); r.Proxy = null; r.Timeout = 3000; r.Method = metodo; if (metodo == "POST") r.ContentLength = 0; using (var s = new StreamReader(r.GetResponse().GetResponseStream())) return s.ReadToEnd(); } catch { return null; }
  }
  /// si la app está abierta, le pide que se cierre. false: está haciendo algo y no puede
  public static bool Cierra() {
    string h = Pide("/api/vortex", "GET"); if (h == null || h.IndexOf("\"vortex\"") < 0) return true;
    string s = Pide("/api/vortex/relevo", "POST"); if (s == null || s.IndexOf("true") < 0) return false;
    for (int i = 0; i < 50; i++) { if (Pide("/api/vortex", "GET") == null) { Thread.Sleep(400); return true; } Thread.Sleep(200); } return false;
  }
  public static void Acceso(string f, string destino, string raiz) {
    dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")); dynamic s = sh.CreateShortcut(f); s.TargetPath = destino; s.WorkingDirectory = raiz; s.Description = "Planifica, revisa y monta los vídeos de tu canal"; s.IconLocation = destino + ",0"; s.Save();
  }
  public static string Escritorio { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolderOption.Create), Nombre + ".lnk"); } }
  public static string Menu { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs, Environment.SpecialFolderOption.Create), Nombre + ".lnk"); } }
  public static void Reintenta(Action a) { for (int i = 0; ; i++) try { a(); return; } catch (Exception e) { if (i >= 8 || !(e is IOException || e is UnauthorizedAccessException)) throw; Thread.Sleep(250); } } // el antivirus lo tiene cogido un momento
  public static List<string> Lee(string raiz) { string f = Path.Combine(raiz, Lista); return File.Exists(f) ? File.ReadAllLines(f, Encoding.UTF8).Where(x => x.Length > 0 && !x.Contains("..") && !Path.IsPathRooted(x)).ToList() : new List<string>(); }
  /// quita esos archivos y las carpetas que se queden vacías
  public static void Quita(string raiz, IEnumerable<string> l, Action<int> va) {
    var dirs = new HashSet<string>(); int n = 0; foreach (string x in l) { string f = Path.Combine(raiz, x); if (File.Exists(f)) Reintenta(() => { File.SetAttributes(f, FileAttributes.Normal); File.Delete(f); }); for (string d = Path.GetDirectoryName(x); !string.IsNullOrEmpty(d); d = Path.GetDirectoryName(d)) dirs.Add(d); if (va != null) va(++n); }
    foreach (string d in dirs.OrderByDescending(x => x.Length)) { string p = Path.Combine(raiz, d); try { if (Directory.Exists(p) && !Directory.EnumerateFileSystemEntries(p).Any()) Directory.Delete(p); } catch { } }
  }
}

/* ---------- la ventana ---------- */
class Ventana : Form {
  protected static readonly Color Fondo = Color.FromArgb(0x0A, 0x1A, 0x1F), Hoja = Color.FromArgb(0x10, 0x26, 0x2D), Tinta = Color.FromArgb(0xE6, 0xF3, 0xF5), Suave = Color.FromArgb(0x96, 0xB0, 0xB8), Cian = Color.FromArgb(0x6F, 0xE7, 0xF2), Sobre = Color.FromArgb(0x06, 0x26, 0x2E), Linea = Color.FromArgb(0x2F, 0x55, 0x60);
  protected Label titulo, texto; protected ProgressBar barra; protected FlowLayoutPanel botones; protected BackgroundWorker obra = new BackgroundWorker { WorkerReportsProgress = true };
  protected int K(int n) { return (int)Math.Round(n * DeviceDpi2 / 96.0); } protected float DeviceDpi2;
  protected Ventana() {
    using (var g = CreateGraphics()) DeviceDpi2 = g.DpiX; Text = Comun.Nombre; BackColor = Fondo; ForeColor = Tinta; Font = new Font("Segoe UI", 10F); FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen; ClientSize = new Size(K(560), K(372));
    Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png")) Controls.Add(new PictureBox { Image = Image.FromStream(s), SizeMode = PictureBoxSizeMode.Zoom, Bounds = new Rectangle(K(28), K(26), K(64), K(64)) });
    titulo = new Label { Bounds = new Rectangle(K(108), K(28), K(424), K(36)), Font = new Font("Segoe UI Semibold", 17F) }; texto = new Label { Bounds = new Rectangle(K(110), K(66), K(422), K(66)), ForeColor = Suave };
    barra = new ProgressBar { Bounds = new Rectangle(K(28), K(238), K(504), K(10)), Visible = false, Maximum = 1000 };
    botones = new FlowLayoutPanel { Bounds = new Rectangle(K(20), K(312), K(520), K(48)), FlowDirection = FlowDirection.RightToLeft, WrapContents = false }; Controls.AddRange(new Control[] { titulo, texto, barra, botones });
  }
  protected Button Boton(string t, bool principal, EventHandler al) {
    var b = new Button { Text = t, AutoSize = true, MinimumSize = new Size(K(104), K(36)), Padding = new Padding(K(8), 0, K(8), 0), FlatStyle = FlatStyle.Flat, BackColor = principal ? Cian : Hoja, ForeColor = principal ? Sobre : Tinta, Font = new Font("Segoe UI Semibold", 10F), Margin = new Padding(K(8), 0, 0, 0) };
    b.FlatAppearance.BorderColor = principal ? Cian : Linea; b.Click += al; botones.Controls.Add(b); if (principal) AcceptButton = b; return b;
  }
  protected CheckBox Casilla(string t, int y, bool si) { var c = new CheckBox { Text = t, Checked = si, Bounds = new Rectangle(K(30), K(y), K(502), K(26)), ForeColor = Tinta }; Controls.Add(c); return c; }
}

#if QUITAR
static class Datos { public const string Version = VERSION.V; }
class Quitar : Ventana {
  readonly string raiz; CheckBox suyo; Button si, no;
  public static void Hace(string raiz, bool datos, Action<int> va) {
    if (!Comun.Cierra()) throw new Exception("Vortex Factory está haciendo algo ahora mismo. Espera a que termine y prueba otra vez.");
    var l = Comun.Lee(raiz); if (l.Count == 0) throw new Exception("No encuentro la lista de lo que se instaló.");
    foreach (string f in new[] { Comun.Escritorio, Comun.Menu }) try { if (!Comun.Tiene("sinaccesos") && File.Exists(f)) { dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")); if (((string)sh.CreateShortcut(f).TargetPath).StartsWith(raiz, StringComparison.OrdinalIgnoreCase)) File.Delete(f); } } catch { }
    int n = 0, total = l.Count; Comun.Quita(raiz, l, x => { if (va != null) va(1000 * ++n / total); });
    try { string v = Path.Combine(raiz, @"beagu\app\herramientas\whisper\vocabulario.txt"); if (File.Exists(v)) File.Copy(v, Path.Combine(raiz, @"datos\vocabulario.txt"), true); } catch { } // las palabras que se le han enseñado son suyas
    foreach (string d in Comun.Sobran) { string p = Path.Combine(raiz, d); if (Directory.Exists(p)) Comun.Reintenta(() => Directory.Delete(p, true)); }
    if (datos) foreach (string d in Comun.Suyas) { string p = Path.Combine(raiz, d); if (Directory.Exists(p)) FileSystem.DeleteDirectory(p, UIOption.OnlyErrorDialogs, RecycleOption.SendToRecycleBin); else if (File.Exists(p)) FileSystem.DeleteFile(p, UIOption.OnlyErrorDialogs, RecycleOption.SendToRecycleBin); }
    File.Delete(Path.Combine(raiz, Comun.Lista)); foreach (string d in new[] { @"beagu\app", "beagu", "" }) { string p = d == "" ? raiz : Path.Combine(raiz, d); try { if (Directory.Exists(p) && !Directory.EnumerateFileSystemEntries(p).Any()) Directory.Delete(p); } catch { } }
    try { using (var k = Registry.CurrentUser.OpenSubKey(Comun.Clave)) if (k != null && string.Equals(k.GetValue("InstallLocation") as string, raiz, StringComparison.OrdinalIgnoreCase)) Registry.CurrentUser.DeleteSubKey(Comun.Clave, false); } catch { }
    try { string f = Path.Combine(Environment.GetEnvironmentVariable("USERPROFILE") ?? "", ".vortex-factory.json"); if (File.Exists(f) && File.ReadAllText(f).Replace(@"\\", @"\").IndexOf(raiz, StringComparison.OrdinalIgnoreCase) >= 0) File.Delete(f); } catch { }
  }
  Quitar(string r) {
    raiz = r; titulo.Text = "Quitar Vortex Factory"; texto.Text = "Se quita la app y los programas que se bajó. Tus notas y tus vídeos no se tocan."; suyo = Casilla("Mandar también a la papelera mis pizarras, mis copias y mi biblioteca", 160, false);
    si = Boton("Quitar", true, (a, b) => { si.Enabled = no.Enabled = suyo.Enabled = false; barra.Visible = true; obra.RunWorkerAsync(suyo.Checked); }); no = Boton("Dejarla", false, (a, b) => Close());
    obra.DoWork += (a, e) => Hace(raiz, (bool)e.Argument, x => obra.ReportProgress(x)); obra.ProgressChanged += (a, e) => barra.Value = Math.Min(1000, e.ProgressPercentage);
    obra.RunWorkerCompleted += (a, e) => { barra.Visible = false; if (e.Error != null) { texto.Text = e.Error.Message; si.Enabled = no.Enabled = suyo.Enabled = true; return; } suyo.Visible = si.Visible = false; titulo.Text = "Ya no está"; texto.Text = Directory.Exists(raiz) ? "He dejado lo tuyo en " + raiz : "No queda nada de la app."; no.Text = "Cerrar"; no.Enabled = true; };
  }
  [STAThread]
  static int Main(string[] args) {
    Comun.Args = args; string yo = Assembly.GetExecutingAssembly().Location, raiz = Comun.Valor("carpeta");
    if (raiz == null || yo.StartsWith(Path.GetFullPath(raiz).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) { // un programa no puede borrarse a sí mismo: se copia fuera y sigue desde allí
      raiz = Path.GetDirectoryName(yo); args = args.Where(x => !x.StartsWith("/carpeta=", StringComparison.OrdinalIgnoreCase)).ToArray(); string copia = Path.Combine(Path.GetTempPath(), "Quitar Vortex Factory.exe"); File.Copy(yo, copia, true); Process.Start(new ProcessStartInfo(copia, "\"/carpeta=" + raiz + "\" " + string.Join(" ", args)) { UseShellExecute = false }); return 0;
    }
    raiz = Path.GetFullPath(raiz).TrimEnd('\\');
    if (Comun.Tiene("silencio")) try { Hace(raiz, Comun.Tiene("datos"), null); return 0; } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    Application.EnableVisualStyles(); Application.Run(new Quitar(raiz)); return 0;
  }
}
#else
static class Datos { public const string Version = VERSION.V; }
class Poner : Ventana {
  TextBox donde; Button cambia, si, no; CheckBox icono, abre; Label sitio, nota; bool puesta;
  static string PorDefecto { get { try { using (var k = Registry.CurrentUser.OpenSubKey(Comun.Clave)) { string s = k == null ? null : k.GetValue("InstallLocation") as string; if (!string.IsNullOrEmpty(s) && Directory.Exists(s)) return s; } } catch { } return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Comun.Nombre); } }
  /// otra copia en este ordenador, en otra carpeta: las dos guardarían los proyectos en el mismo sitio del navegador
  static string Otra(string raiz) { try { string f = Path.Combine(Environment.GetEnvironmentVariable("USERPROFILE") ?? "", ".vortex-factory.json"); if (!File.Exists(f)) return null; var m = Regex.Match(File.ReadAllText(f), "\"vortex\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\""); if (!m.Success) return null; string p = Regex.Unescape(m.Groups[1].Value); return File.Exists(p) && !p.StartsWith(raiz + "\\", StringComparison.OrdinalIgnoreCase) ? Path.GetDirectoryName(Path.GetDirectoryName(p)) : null; } catch { return null; } }
  static string Mal(string raiz) {
    if (!Environment.Is64BitOperatingSystem || Environment.OSVersion.Version.Major < 6 || (Environment.OSVersion.Version.Major == 6 && Environment.OSVersion.Version.Minor < 2)) return "Hace falta Windows 10 u 11 de 64 bits.";
    if (raiz.Length > 120) return "Esa carpeta tiene un nombre demasiado largo. Elige una más corta."; if (Path.GetPathRoot(raiz).TrimEnd('\\') == raiz.TrimEnd('\\')) return "Elige una carpeta, no el disco entero.";
    if (Directory.Exists(raiz) && Directory.EnumerateFileSystemEntries(raiz).Any() && !File.Exists(Path.Combine(raiz, Comun.Lista)) && !Comun.Suyas.Any(d => Directory.Exists(Path.Combine(raiz, d)))) return "En esa carpeta ya hay otras cosas. Elige una vacía.";
    try { if (new DriveInfo(Path.GetPathRoot(raiz)).AvailableFreeSpace < 600000000L) return "No hay sitio en ese disco. Hacen falta unos 600 MB, y más para los programas que se bajan luego."; } catch { } return null;
  }
  static void Hace(string raiz, bool icono, Action<int> va) {
    string mal = Mal(raiz); if (mal != null) throw new Exception(mal); if (!Comun.Cierra()) throw new Exception("Vortex Factory está abierta y haciendo algo. Espera a que termine, ciérrala y prueba otra vez.");
    Directory.CreateDirectory(raiz); var antes = Comun.Lee(raiz); var ahora = new List<string>();
    using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("carga.zip")) using (var z = new ZipArchive(s, ZipArchiveMode.Read)) {
      long total = Math.Max(1, z.Entries.Sum(e => e.Length)), van = 0; var trozo = new byte[1 << 20];
      foreach (var e in z.Entries.Where(e => !e.FullName.EndsWith("/"))) ahora.Add(Regex.Replace(e.FullName, "^\\./", "").Replace('/', '\\'));
      File.WriteAllLines(Path.Combine(raiz, Comun.Lista), antes.Union(ahora), new UTF8Encoding(false)); // si se corta a medias, se sabe qué hay que quitar
      foreach (var e in z.Entries.Where(e => !e.FullName.EndsWith("/"))) {
        string f = Path.GetFullPath(Path.Combine(raiz, Regex.Replace(e.FullName, "^\\./", "").Replace('/', '\\'))); if (!f.StartsWith(raiz + "\\", StringComparison.OrdinalIgnoreCase)) throw new Exception("El instalador está dañado. Vuelve a descargarlo.");
        Directory.CreateDirectory(Path.GetDirectoryName(f)); string tmp = f + ".nuevo"; using (var o = e.Open()) using (var d = File.Create(tmp)) { int n; while ((n = o.Read(trozo, 0, trozo.Length)) > 0) { d.Write(trozo, 0, n); van += n; if (va != null) va((int)(990 * van / total)); } }
        Comun.Reintenta(() => { if (File.Exists(f)) { File.SetAttributes(f, FileAttributes.Normal); File.Delete(f); } File.Move(tmp, f); });
      }
    }
    Comun.Quita(raiz, antes.Except(ahora, StringComparer.OrdinalIgnoreCase).ToList(), null); File.WriteAllLines(Path.Combine(raiz, Comun.Lista), ahora, new UTF8Encoding(false)); // lo que ya no trae esta versión
    string exe = Path.Combine(raiz, Comun.Nombre + ".exe"); if (!Comun.Tiene("sinaccesos")) {
      Directory.CreateDirectory(Path.GetDirectoryName(Comun.Menu)); Comun.Acceso(Comun.Menu, exe, raiz); if (icono) Comun.Acceso(Comun.Escritorio, exe, raiz);
      using (var k = Registry.CurrentUser.CreateSubKey(Comun.Clave)) { string q = Path.Combine(raiz, "Desinstalar.exe"); k.SetValue("DisplayName", Comun.Nombre); k.SetValue("DisplayVersion", Datos.Version); k.SetValue("Publisher", Comun.Nombre); k.SetValue("DisplayIcon", exe); k.SetValue("InstallLocation", raiz); k.SetValue("UninstallString", "\"" + q + "\""); k.SetValue("QuietUninstallString", "\"" + q + "\" /silencio"); k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1); k.SetValue("EstimatedSize", (int)(ahora.Sum(x => new FileInfo(Path.Combine(raiz, x)).Length) / 1024)); }
    }
    if (va != null) va(1000);
  }
  Poner() {
    puesta = File.Exists(Path.Combine(PorDefecto, Comun.Lista)); titulo.Text = puesta ? "Poner al día Vortex Factory" : "Instalar Vortex Factory";
    texto.Text = puesta ? "Cambia la app por la versión " + Datos.Version + ". Tus pizarras, tus copias y tus ajustes se quedan como están." : "Planifica, revisa y monta los vídeos de tu canal, en tu ordenador. Gratis y de código abierto (licencia AGPL 3).";
    sitio = new Label { Text = "Se instala en", Bounds = new Rectangle(K(28), K(142), K(300), K(22)) }; donde = new TextBox { Text = PorDefecto, Bounds = new Rectangle(K(30), K(166), K(400), K(26)), BackColor = Hoja, ForeColor = Tinta, BorderStyle = BorderStyle.FixedSingle, ReadOnly = puesta };
    cambia = new Button { Text = "Cambiar…", Bounds = new Rectangle(K(438), K(164), K(94), K(29)), FlatStyle = FlatStyle.Flat, BackColor = Hoja, ForeColor = Tinta, Visible = !puesta }; cambia.FlatAppearance.BorderColor = Linea;
    cambia.Click += (a, b) => { using (var d = new FolderBrowserDialog { Description = "¿Dónde instalo Vortex Factory? Haré una carpeta dentro." }) if (d.ShowDialog(this) == DialogResult.OK) donde.Text = Path.Combine(d.SelectedPath, Comun.Nombre); };
    icono = Casilla("Poner un icono en el escritorio", 204, true); nota = new Label { Bounds = new Rectangle(K(28), K(256), K(504), K(48)), ForeColor = Suave, Text = puesta ? "" : "La primera vez que la abras te dirá qué programas le faltan y los bajará contigo." }; Controls.AddRange(new Control[] { sitio, donde, cambia, nota });
    abre = Casilla("Abrir Vortex Factory al cerrar", 164, true); abre.Visible = false;
    si = Boton(puesta ? "Poner al día" : "Instalar", true, (a, b) => Empieza()); no = Boton("Salir", false, (a, b) => Close());
    obra.DoWork += (a, e) => { var x = (object[])e.Argument; Hace((string)x[0], (bool)x[1], n => obra.ReportProgress(n)); }; obra.ProgressChanged += (a, e) => barra.Value = Math.Min(1000, e.ProgressPercentage);
    obra.RunWorkerCompleted += (a, e) => { Ocupada(false); if (e.Error != null) { nota.ForeColor = Color.FromArgb(0xFF, 0x9F, 0x8E); nota.Text = e.Error.Message; return; } Lista(); };
    FormClosing += (a, e) => { if (obra.IsBusy) e.Cancel = true; };
  }
  void Ocupada(bool s) { barra.Visible = s; donde.Enabled = cambia.Enabled = icono.Enabled = si.Enabled = no.Enabled = !s; if (s) { nota.ForeColor = Suave; nota.Text = "Copiando los archivos…"; } }
  void Empieza() {
    string raiz; try { raiz = Path.GetFullPath(Environment.ExpandEnvironmentVariables(donde.Text.Trim())).TrimEnd('\\'); } catch { nota.Text = "Esa carpeta no vale."; return; } donde.Text = raiz; string o = Otra(raiz);
    if (o != null && MessageBox.Show(this, "Ya tienes Vortex Factory en:\n" + o + "\n\nCon dos a la vez, tus proyectos saldrían en las dos y podrías liarte. ¿La instalo aquí igualmente?", Comun.Nombre, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
    Ocupada(true); obra.RunWorkerAsync(new object[] { raiz, icono.Checked });
  }
  void Lista() {
    titulo.Text = "Ya está"; texto.Text = "La tienes en el menú Inicio" + (icono.Checked ? " y en el escritorio" : "") + ". Para quitarla, ve a Configuración › Aplicaciones."; sitio.Visible = donde.Visible = cambia.Visible = icono.Visible = no.Visible = false; nota.Text = ""; abre.Visible = true; si.Visible = false;
    Boton("Terminar", true, (a, b) => { if (abre.Checked) Process.Start(new ProcessStartInfo(Path.Combine(donde.Text, Comun.Nombre + ".exe")) { WorkingDirectory = donde.Text, UseShellExecute = false }); Close(); }).Focus();
  }
  [STAThread]
  static int Main(string[] args) {
    Comun.Args = args; if (Comun.Tiene("silencio")) try { string r = Path.GetFullPath(Comun.Valor("carpeta") ?? PorDefecto).TrimEnd('\\'); Hace(r, !Comun.Tiene("sinicono"), null); return 0; } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); Application.Run(new Poner()); return 0;
  }
}
#endif
