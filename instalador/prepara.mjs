// Hace la versión para los demás: node instalador/prepara.mjs [--sin-compilar] [--solo-codigo] [--solo-web] [--repo=quien/nombre] [--web=https://direccion]
//   salida/codigo/                    el código de las dos partes juntas y limpio, para publicarlo (sin historial, notas de trabajo ni nada de nadie)
//   salida/carga/                     lo que se instala
//   salida/Instalar-Vortex-Factory.exe
//   salida/web/                       la página de descarga, con la versión y la huella puestas (web/ lleva los huecos)
// Si encuentra algo personal, se para: PROHIBIDO dice qué busca.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { dondeBeagu } from '../app/servidor/beagu.mjs';

const AQUI = import.meta.dirname, RAIZ = path.join(AQUI, '..'), APP = path.join(RAIZ, 'app'), BEAGU = dondeBeagu(), SALIDA = path.join(AQUI, 'salida'), CODIGO = path.join(SALIDA, 'codigo'), CARGA = path.join(SALIDA, 'carga'), O = new Set(process.argv.slice(2));
const { version } = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')), WIN = process.env.SystemRoot || 'C:\\Windows', TAR = path.join(WIN, 'System32', 'tar.exe'), CSC = path.join(WIN, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const corre = (exe, args, o = {}) => execFileSync(exe, args, { encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'inherit'], ...o }), t0 = Date.now(), di = t => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(3)} s  ${t}`);
const copia = (de, a) => { fs.mkdirSync(path.dirname(a), { recursive: true }); fs.cpSync(de, a, { recursive: true, dereference: true }); };
/** los archivos del repositorio que hay en una carpeta, también los que aún no tienen commit */
const archivos = (raiz, ...que) => corre('git', ['-C', raiz, 'ls-files', '-co', '--exclude-standard', '-z', '--', ...que]).split('\0').filter(f => f && fs.existsSync(path.join(raiz, f)));
const NO_BEAGU = /^(\.claude|\.git|tests|docs\/(?!marca)|scripts|revision|instalar-|iniciar\.cmd|servidor\.ps1|playwright\.config|conector\/(manifest\.json|icon\.png))/;

/* ---------- el código, junto y limpio ---------- */
/** lo personal de quien publica no se escribe aquí, que esto también se publica: va en datos/, una expresión por línea */
const LISTA = path.join(RAIZ, 'datos', 'lo que no se publica.txt'), suyo = fs.existsSync(LISTA) ? fs.readFileSync(LISTA, 'utf8').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#')).map(l => new RegExp(l, 'i')) : [];
if (!suyo.length) console.warn('Sin «datos/lo que no se publica.txt» solo se buscan claves, no nombres ni carpetas.');
const PROHIBIDO = [...suyo, /BEGIN [A-Z ]*PRIVATE KEY|sk-ant-[\w-]{20}|gh[pousr]_\w{30}/, /[\w.+-]+@(gmail|hotmail|outlook|yahoo|icloud)\.\w+/i];
/** los nombres de los demás también son suyos: aparecen en licencias y se respetan */
const revisa = raiz => { const mal = []; for (const f of fs.readdirSync(raiz, { recursive: true, withFileTypes: true })) { if (!f.isFile() || /\.(png|ico|ttf|woff2?|wasm|onnx|exe|dll|jpg|zip)$/i.test(f.name)) continue; const r = path.join(f.parentPath, f.name), rel = path.relative(raiz, r); if (/(^|\/)(licencias|node_modules)\/|playwright-core/.test(rel.replaceAll('\\', '/'))) continue; const t = fs.readFileSync(r, 'utf8'); for (const re of PROHIBIDO) { const m = re.exec(t); if (m) mal.push(`${rel}:${t.slice(0, m.index).split('\n').length}: ${t.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}`); } } return mal; };
function codigo() {
  fs.rmSync(CODIGO, { recursive: true, force: true });
  for (const f of archivos(RAIZ, 'app', 'instalador', 'web')) copia(path.join(RAIZ, f), path.join(CODIGO, f));
  for (const f of archivos(BEAGU)) if (!NO_BEAGU.test(f)) copia(path.join(BEAGU, f), path.join(CODIGO, 'beagu', 'app', f));
  for (const [de, a] of [['textos/LEEME.md', 'README.md'], ['textos/CONTRIBUIR.md', 'CONTRIBUIR.md'], ['licencias/agpl.txt', 'LICENSE'], ['textos/LICENCIAS.md', 'LICENCIAS.md']]) copia(path.join(AQUI, de), path.join(CODIGO, a));
  fs.writeFileSync(path.join(CODIGO, '.gitignore'), ['node_modules/', 'dist/', 'dist-*/', 'test-results/', '/datos/', '/node/', '/instalador/salida/', ...['medios', 'biblioteca', 'copias', 'inbox', 'exportados', 'herramientas', 'revision'].map(d => `/beagu/app/${d}/`), '/beagu/app/ajustes.json', '/beagu/app/musica/*', '!/beagu/app/musica/LEEME.txt', ''].join('\n'));
  const mal = revisa(CODIGO); if (mal.length) { console.error('Hay algo personal en el código:\n  ' + mal.join('\n  ')); process.exit(1); }
}

/* ---------- lo que se instala ---------- */
function carga() {
  fs.rmSync(CARGA, { recursive: true, force: true }); const de = path.join(CODIGO, 'app'), beagu = path.join(CODIGO, 'beagu', 'app'), en = path.join(CARGA, 'beagu', 'app');
  for (const f of ['servidor.mjs', 'vortex.mjs', 'package.json', 'servidor', 'comun', 'recetas']) copia(path.join(de, f), path.join(CARGA, 'app', f)); copia(path.join(APP, 'dist'), path.join(CARGA, 'app', 'dist'));
  for (const f of ['servidor.mjs', 'package.json', 'index.html', 'servidor', 'conector', 'docs', 'src', 'musica']) copia(path.join(beagu, f), path.join(en, f)); copia(path.join(BEAGU, 'dist'), path.join(en, 'dist'));
  copia(path.join(BEAGU, 'node_modules', 'playwright-core'), path.join(en, 'node_modules', 'playwright-core')); // pinta los rótulos con el navegador del ordenador
  copia(path.join(BEAGU, 'herramientas', 'deteccion', 'face_detection_yunet_2023mar.onnx'), path.join(en, 'herramientas', 'deteccion', 'face_detection_yunet_2023mar.onnx'));
  copia(process.execPath, path.join(CARGA, 'node', 'node.exe')); copia(path.join(AQUI, 'licencias'), path.join(CARGA, 'licencias')); copia(path.join(CODIGO, 'LICENSE'), path.join(CARGA, 'LICENSE.txt')); copia(path.join(CODIGO, 'LICENCIAS.md'), path.join(CARGA, 'LICENCIAS.md'));
  const mal = revisa(CARGA); if (mal.length) { console.error('Hay algo personal en lo que se instala:\n  ' + mal.join('\n  ')); process.exit(1); }
}

/* ---------- los programas de Windows ---------- */
function compila(salida, fuente, { recursos = [], define = '', tipo = 'winexe' } = {}) {
  const v = path.join(SALIDA, 'Version.cs'); fs.writeFileSync(v, `static class VERSION { public const string V = "${version}"; }`);
  corre(CSC, ['/nologo', `/target:${tipo}`, '/platform:x64', '/optimize+', '/codepage:65001', `/out:${salida}`, `/win32icon:${path.join(APP, 'public', 'icono.ico')}`, `/win32manifest:${path.join(AQUI, 'app.manifest')}`, ...(define ? [`/define:${define}`] : []), ...['System.IO.Compression.dll', 'Microsoft.VisualBasic.dll', 'Microsoft.CSharp.dll', 'System.Core.dll'].map(r => `/r:${r}`), ...recursos.map(([f, n]) => `/resource:${f},${n}`), path.join(AQUI, fuente), v]); fs.rmSync(v);
}
function instalador() {
  const logo = [path.join(AQUI, 'logo', 'ventana.png'), 'logo.png'], zip = path.join(SALIDA, 'carga.zip'), exe = path.join(SALIDA, 'Instalar-Vortex-Factory.exe');
  compila(path.join(CARGA, 'Vortex Factory.exe'), 'Lanzador.cs'); compila(path.join(CARGA, 'Desinstalar.exe'), 'Instalador.cs', { define: 'QUITAR', recursos: [logo] }); di('programas de Windows');
  fs.rmSync(zip, { force: true }); corre(TAR, ['--format=zip', '-cf', zip, '-C', CARGA, ...fs.readdirSync(CARGA)]); di('comprimido');
  compila(exe, 'Instalador.cs', { recursos: [logo, [zip, 'carga.zip']] }); fs.rmSync(zip);
  const b = fs.readFileSync(exe), sha = crypto.createHash('sha256').update(b).digest('hex'); fs.writeFileSync(exe + '.sha256.txt', `${sha}  Instalar-Vortex-Factory.exe\n`); fs.writeFileSync(path.join(SALIDA, 'version.json'), JSON.stringify({ version, bytes: b.length, sha256: sha, fecha: new Date().toISOString().slice(0, 10) }, null, 2)); return `${(b.length / 1e6).toFixed(0)} MB`;
}

/* ---------- la página de descarga ---------- */
/** web/ con la versión, el tamaño y la huella puestos. --repo=quien/nombre: el instalador y el código están en GitHub; sin él, el instalador va al lado de la página. --web=dirección: para que salga la imagen al compartir el enlace, que tiene que ir entera */
function web() {
  const { version: v, bytes, sha256 } = JSON.parse(fs.readFileSync(path.join(SALIDA, 'version.json'), 'utf8')), repo = [...O].find(x => x.startsWith('--repo='))?.slice(7), en = path.join(SALIDA, 'web'); fs.rmSync(en, { recursive: true, force: true }); copia(path.join(RAIZ, 'web'), en);
  const da = { version: v, mb: String(Math.round(bytes / 1e6)), sha: sha256, descarga: repo ? `https://github.com/${repo}/releases/latest/download/Instalar-Vortex-Factory.exe` : 'Instalar-Vortex-Factory.exe', codigo: `https://github.com/${repo}` };
  let t = fs.readFileSync(path.join(en, 'index.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => da[k]); const sitio = [...O].find(x => x.startsWith('--web='))?.slice(6).replace(/\/$/, ''); if (sitio) t = t.replace('content="img/portada.png"', `content="${sitio}/img/portada.png"`).replace('<meta property="og:title"', `<link rel="canonical" href="${sitio}/">\n<meta property="og:url" content="${sitio}/">\n<meta property="og:title"`);
  if (!repo) t = t.replace(/<!--codigo-->[\s\S]*?<!--\/codigo-->/g, ''); fs.writeFileSync(path.join(en, 'index.html'), t);
  if (!repo) for (const x of ['', '.sha256.txt']) fs.copyFileSync(path.join(SALIDA, 'Instalar-Vortex-Factory.exe' + x), path.join(en, 'Instalar-Vortex-Factory.exe' + x));
}

fs.mkdirSync(SALIDA, { recursive: true });
if (O.has('--solo-web')) { web(); di('página en ' + path.relative(RAIZ, path.join(SALIDA, 'web'))); process.exit(0); }
if (!O.has('--sin-compilar')) { const vite = d => corre(process.execPath, [path.join(d, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'error'], { cwd: d }); vite(APP); vite(BEAGU); di('compilado'); }
codigo(); di('código limpio en ' + path.relative(RAIZ, CODIGO)); if (O.has('--solo-codigo')) process.exit(0);
carga(); di('carpeta de instalación'); di('instalador de ' + instalador()); web(); di('página en ' + path.relative(RAIZ, path.join(SALIDA, 'web')));
