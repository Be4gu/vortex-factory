// «Vortex Factory.exe»: arranca el servidor de la app con su propio Node, sin ventana negra, y sale. Si no arranca, lo dice y enseña el registro.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Vortex Factory")]
[assembly: System.Reflection.AssemblyProduct("Vortex Factory")]
static class Lanzador {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Inicio { public int cb; public string a, escritorio, titulo; public int x, y, an, al, cx, cy, relleno, banderas; public short ver, b; public IntPtr c, entrada, salida, error; }
  [StructLayout(LayoutKind.Sequential)] struct Proceso { public IntPtr proceso, hilo; public int id, idHilo; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CreateProcess(string app, StringBuilder orden, IntPtr a, IntPtr b, bool hereda, int banderas, IntPtr entorno, string carpeta, ref Inicio i, out Proceso p);
  [DllImport("kernel32.dll")] static extern int WaitForSingleObject(IntPtr h, int ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out int codigo);

  [STAThread]
  static int Main() {
    string raiz = AppDomain.CurrentDomain.BaseDirectory, node = Path.Combine(raiz, "node", "node.exe"), guion = Path.Combine(raiz, "app", "vortex.mjs"), datos = Path.Combine(raiz, "datos"), registro = Path.Combine(datos, "registro.txt");
    try {
      if (!File.Exists(node) || !File.Exists(guion)) return Falla("Faltan archivos de Vortex Factory. Vuelve a pasar el instalador: tus datos no se tocan.", null);
      Directory.CreateDirectory(datos);
      if (File.Exists(registro) && new FileInfo(registro).Length > 1000000) { File.Delete(registro + ".1"); File.Move(registro, registro + ".1"); }
      using (var f = new FileStream(registro, FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete | FileShare.Inheritable)) {
        byte[] t = Encoding.UTF8.GetBytes("\r\n--- " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "\r\n"); f.Write(t, 0, t.Length); f.Flush();
        IntPtr h = f.SafeFileHandle.DangerousGetHandle();
        var i = new Inicio(); i.cb = Marshal.SizeOf(typeof(Inicio)); i.banderas = 0x100; i.salida = h; i.error = h; Proceso p; // 0x100: usa estas salidas
        if (!CreateProcess(node, new StringBuilder("\"" + node + "\" --no-warnings \"" + guion + "\""), IntPtr.Zero, IntPtr.Zero, true, 0x08000000, IntPtr.Zero, Path.Combine(raiz, "app"), ref i, out p)) return Falla("Windows no ha dejado arrancar la app. Puede que la haya bloqueado el antivirus.", registro); // 0x08000000: sin ventana
        if (WaitForSingleObject(p.proceso, 12000) == 0) { int c; GetExitCodeProcess(p.proceso, out c); if (c != 0) return Falla("Vortex Factory se ha cerrado al arrancar.", registro); } // ya había una abierta: enseña su ventana y sale con 0
      }
      return 0;
    } catch (Exception e) { return Falla("No he podido abrir Vortex Factory: " + e.Message, null); }
  }
  static int Falla(string que, string registro) {
    if (Environment.GetEnvironmentVariable("VORTEX_SILENCIO") != null) { Console.Error.WriteLine(que); return 1; }
    if (registro == null) MessageBox.Show(que, "Vortex Factory", MessageBoxButtons.OK, MessageBoxIcon.Error);
    else if (MessageBox.Show(que + "\n\n¿Quieres ver qué ha pasado?", "Vortex Factory", MessageBoxButtons.YesNo, MessageBoxIcon.Error) == DialogResult.Yes) Process.Start("notepad.exe", "\"" + registro + "\"");
    return 1;
  }
}
