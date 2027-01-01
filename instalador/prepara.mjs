// Hace el instalador y la página: node instalador/prepara.mjs [--sin-compilar] [--solo-revisar] [--solo-web] [--repo=quien/nombre] [--web=https://direccion]
//   salida/limpio/                    los archivos del repositorio, sin nada de lo que guarda quien usa la app
//   salida/carga/                     lo que se instala
//   salida/Instalar-Vortex-Factory.exe
//   salida/web/                       la página, con el enlace a GitHub puesto (web/ lleva el hueco)
// Antes de hacer nada mira que no haya nada personal: PROHIBIDO dice qué busca.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const AQUI = import.meta.dirname, RAIZ = path.join(AQUI, '..'), APP = path.join(RAIZ, 'app'), BEAGU = path.join(RAIZ, 'beagu', 'app'), SALIDA = path.join(AQUI, 'salida'), CODIGO = path.join(SALIDA, 'limpio'), CARGA = path.join(SALIDA, 'carga'), O = new Set(process.argv.slice(2));
const { version } = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')), WIN = process.env.SystemRoot || 'C:\\Windows', TAR = path.join(WIN, 'System32', 'tar.exe'), CSC = path.join(WIN, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const corre = (exe, args, o = {}) => execFileSync(exe, args, { encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'inherit'], ...o }), t0 = Date.now(), di = t => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(3)} s  ${t}`);
const copia = (de, a) => { fs.mkdirSync(path.dirname(a), { recursive: true }); fs.cpSync(de, a, { recursive: true, dereference: true }); };
/** los archivos del repositorio que hay en una carpeta, también los que aún no tienen commit */
const archivos = (raiz, ...que) => corre('git', ['-C', raiz, 'ls-files', '-co', '--exclude-standard', '-z', '--', ...que]).split('\0').filter(f => f && fs.existsSync(path.join(raiz, f)));

/* ---------- el código, limpio ---------- */
/** lo personal de quien publica no se escribe aquí, que esto también se publica: va en datos/, una expresión por línea */
const LISTA = path.join(RAIZ, 'datos', 'lo que no se publica.txt'), suyo = fs.existsSync(LISTA) ? fs.readFileSync(LISTA, 'utf8').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#')).map(l => new RegExp(l, 'i')) : [];
if (!suyo.length) console.warn('Sin «datos/lo que no se publica.txt» solo se buscan claves, no nombres ni carpetas.');
const PROHIBIDO = [...suyo, /BEGIN [A-Z ]*PRIVATE KEY|sk-ant-[\w-]{20}|gh[pousr]_\w{30}/, /[\w.+-]+@(gmail|hotmail|outlook|yahoo|icloud)\.\w+/i];
/** los nombres de los demás también son suyos: aparecen en licencias y se respetan */
const revisa = raiz => { const mal = []; for (const f of fs.readdirSync(raiz, { recursive: true, withFileTypes: true })) { if (!f.isFile() || /\.(png|ico|ttf|woff2?|wasm|onnx|exe|dll|jpg|zip)$/i.test(f.name)) continue; const r = path.join(f.parentPath, f.name), rel = path.relative(raiz, r); if (/(^|\/)(licencias|node_modules)\/|playwright-core/.test(rel.replaceAll('\\', '/'))) continue; const t = fs.readFileSync(r, 'utf8'); for (const re of PROHIBIDO) { const m = re.exec(t); if (m) mal.push(`${rel}:${t.slice(0, m.index).split('\n').length}: ${t.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}`); } } return mal; };
function codigo() {
  const lista = archivos(RAIZ); fs.rmSync(CODIGO, { recursive: true, force: true }); for (const f of lista) copia(path.join(RAIZ, f), path.join(CODIGO, f));
  const mal = revisa(CODIGO); if (mal.length) { console.error('Hay algo personal en el código:\n  ' + mal.join('\n  ')); process.exit(1); }
}

/* ---------- lo que se instala ---------- */
async function carga() {
  fs.rmSync(CARGA, { recursive: true, force: true }); const de = path.join(CODIGO, 'app'), beagu = path.join(CODIGO, 'beagu', 'app'), en = path.join(CARGA, 'beagu', 'app');
  for (const f of ['servidor.mjs', 'vortex.mjs', 'package.json', 'servidor', 'comun', 'recetas']) copia(path.join(de, f), path.join(CARGA, 'app', f)); copia(path.join(APP, 'dist'), path.join(CARGA, 'app', 'dist'));
  for (const f of ['servidor.mjs', 'package.json', 'index.html', 'servidor', 'conector', 'docs', 'src', 'musica', 'scripts']) copia(path.join(beagu, f), path.join(en, f)); copia(path.join(BEAGU, 'dist'), path.join(en, 'dist'));
  await (await import(pathToFileURL(path.join(BEAGU, 'scripts', 'exportar-rotulos', 'compila.mjs')).href)).compila(path.join(en, 'scripts', 'exportar-rotulos', 'listo')); // quien la instala no tiene con qué compilarla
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
/** web/ con el enlace a GitHub puesto: el de este repositorio, o el que diga --repo. --web=dirección: para que salga la imagen al compartir el enlace, que tiene que ir entera */
const origen = () => { try { return /github\.com[/:]([^/]+\/[^/]+?)(\.git)?\s*$/.exec(corre('git', ['-C', RAIZ, 'remote', 'get-url', 'origin'], { stdio: ['ignore', 'pipe', 'ignore'] }))?.[1]; } catch { return null; } };
function web() {
  const dame = k => [...O].find(x => x.startsWith(k))?.slice(k.length).replace(/\/$/, ''), repo = dame('--repo=') || origen(), sitio = dame('--web='), en = path.join(SALIDA, 'web'); if (!repo) return di('sin repositorio en GitHub no se hace la página: dilo con --repo=quien/nombre');
  fs.rmSync(en, { recursive: true, force: true }); copia(path.join(RAIZ, 'web'), en); let t = fs.readFileSync(path.join(en, 'index.html'), 'utf8').replaceAll('{{codigo}}', `https://github.com/${repo}`);
  if (sitio) t = t.replace('content="img/portada.png"', `content="${sitio}/img/portada.png"`).replace('<meta property="og:title"', `<link rel="canonical" href="${sitio}/">\n<meta property="og:url" content="${sitio}/">\n<meta property="og:title"`);
  fs.writeFileSync(path.join(en, 'index.html'), t); di('página en ' + path.relative(RAIZ, en));
}

fs.mkdirSync(SALIDA, { recursive: true });
if (O.has('--solo-web')) { web(); process.exit(0); }
if (O.has('--solo-revisar')) { codigo(); di('revisado: nada personal'); process.exit(0); }
if (!O.has('--sin-compilar')) { const vite = d => corre(process.execPath, [path.join(d, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'error'], { cwd: d }); vite(APP); vite(BEAGU); di('compilado'); }
codigo(); di('código limpio en ' + path.relative(RAIZ, CODIGO));
await carga(); di('carpeta de instalación'); di('instalador de ' + instalador()); web();
