// Exporta rótulos (animaciones de Beagu Studio) para DaVinci, sin abrir la app: un MOV con transparencia por rótulo (o una secuencia PNG).
// Pinta con el mismo motor que la app (src/engine) en un navegador sin ventana (Brave, Chrome o Edge) y lee los
// proyectos de la última copia de seguridad automática (copias/AAAA-MM-DD_HHMM.json), así que respeta lo retocado a mano.
// Uso: npm run rotulos -- --buscar "Vuelta · R" [opciones]   (ver LEEME.md)
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(AQUI, '..', '..');
const require = createRequire(import.meta.url);
const { findFfmpeg } = require('../../servidor/ffmpeg.cjs'), { servicio } = require('../../servidor/mov.cjs');

/* ---------- opciones ---------- */
function leerOpciones(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const k = argv[i].slice(2), v = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    o[k] = v;
  }
  return o;
}
const O = leerOpciones(process.argv.slice(2));
const AYUDA = `Exporta rótulos de Beagu Studio con transparencia para DaVinci.

  npm run rotulos -- --buscar "Vuelta · R" [opciones]

  --buscar TEXTO      animaciones cuyo nombre lleve este texto (obligatorio; sin importar mayúsculas ni tildes)
  --solo R10,R20      solo las que empiecen por esos códigos o lleven ese texto
  --salida CARPETA    dónde dejarlas (por defecto, «07 Overlays» del vídeo activo del canal)
  --hoja ARCHIVO.md   hoja de montaje con «| R01 | 0:17.2 |…»: añade el minuto al nombre (R01_portada_0m17)
  --formato mov       mov (un archivo ProRes 4444 por rótulo; por defecto) o png (una carpeta con la secuencia)
  --ancho 2560        ancho de salida en píxeles (por defecto 2560 → 2560×1440)
  --fps 29.97         29.97 (por defecto), 30, 25, 24, 23.976, 50, 59.94 o 60
  --navegadores 3     cuántos navegadores sin ventana en paralelo
  --copia ARCHIVO     una copia de copias/ concreta (por defecto, la más reciente)
  --lista             solo enseña qué exportaría, sin pintar nada`;
if (O.ayuda || O.help || !O.buscar || O.buscar === true) { console.log(AYUDA); process.exit(O.buscar ? 0 : 1); }

const sinTildes = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const FPS = { '23.976': [24000, 1001], '24': [24, 1], '25': [25, 1], '29.97': [30000, 1001], '30': [30, 1], '50': [50, 1], '59.94': [60000, 1001], '60': [60, 1] };
const fps = FPS[String(O.fps || '29.97').replace(',', '.')];
if (!fps) { console.error(`--fps ${O.fps} no vale: usa ${Object.keys(FPS).join(', ')}.`); process.exit(1); }
const FD = fps[1] / fps[0], ANCHO = Math.max(320, Math.round(+O.ancho || 2560)), NW = Math.max(1, Math.min(8, Math.round(+O.navegadores || 3)));
const FORMATO = O.formato === 'png' ? 'png' : 'mov', FPS_N = +String(O.fps || '29.97').replace(',', '.');

/* ---------- proyectos: de la última copia de seguridad de la app ---------- */
const COPIAS = path.join(APP, 'copias');
const archivoCopia = O.copia ? path.resolve(String(O.copia))
  : (() => { const fs_ = fs.existsSync(COPIAS) ? fs.readdirSync(COPIAS).filter(f => /^\d{4}-\d{2}-\d{2}_\d{4}\.json$/.test(f)).sort() : []; return fs_.length ? path.join(COPIAS, fs_[fs_.length - 1]) : null; })();
if (!archivoCopia || !fs.existsSync(archivoCopia)) { console.error('No encuentro ninguna copia de seguridad en ' + COPIAS + ' (se hacen solas con la app abierta).'); process.exit(1); }
const copia = JSON.parse(fs.readFileSync(archivoCopia, 'utf8'));
const buscar = sinTildes(O.buscar), solo = O.solo && O.solo !== true ? String(O.solo).split(',').map(s => sinTildes(s.trim())).filter(Boolean) : null;

// minutos de la hoja de montaje («| R01 | 0:17.2 |»), para el nombre de la carpeta
const minutos = {};
if (O.hoja && O.hoja !== true) {
  const txt = fs.readFileSync(path.resolve(String(O.hoja)), 'utf8');
  for (const m of txt.matchAll(/^\| (R\d\d) \| (\d+):(\d+(?:[.,]\d+)?) \|/gm)) minutos[m[1]] = +m[2] * 60 + +m[3].replace(',', '.');
}
function carpetaDe(nombre, doc) {
  const base = String(doc.file || nombre).replace(/[\\/:*?"<>|]/g, '').trim();
  const m = /(?:^|_)(R\d\d_.+)$/.exec(base);
  let id = m ? m[1] : base.replace(/\s+/g, '_');
  const code = (/^R\d\d/.exec(id) || [])[0];
  if (code && minutos[code] != null) { const s = minutos[code]; id += `_${Math.floor(s / 60)}m${String(Math.floor(s % 60)).padStart(2, '0')}`; }
  return id;
}
const jobs = (copia.proyectos || [])
  .filter(p => p.kind === 'motion' && p.doc && sinTildes(p.name || '').includes(buscar))
  .map(p => ({ nombre: p.name, id: carpetaDe(p.name, p.doc), doc: p.doc, ancho: ANCHO, fd: FD, fps: FPS_N, formato: FORMATO }))
  .filter(j => !solo || solo.some(s => sinTildes(j.id).startsWith(s) || sinTildes(j.nombre).includes(s)))
  .sort((a, b) => a.id.localeCompare(b.id));
if (!jobs.length) { console.error(`Ninguna animación de la copia ${path.basename(archivoCopia)} lleva «${O.buscar}»${solo ? ' (con --solo ' + O.solo + ')' : ''}.`); process.exit(1); }

/* ---------- carpeta de salida ---------- */
function salidaPorDefecto() {
  try { const a = JSON.parse(fs.readFileSync(path.join(APP, 'exportados', 'canal-activo.json'), 'utf8')); if (a && a.ruta && fs.existsSync(a.ruta)) return path.join(a.ruta, '07 Overlays'); } catch (e) { /* sin vídeo activo */ }
  return path.join(APP, 'exportados', 'overlays');
}
const SALIDA = O.salida && O.salida !== true ? path.resolve(String(O.salida)) : salidaPorDefecto();
const nFot = j => Math.max(1, Math.round(j.doc.dur / FD));
const total = jobs.reduce((a, j) => a + nFot(j), 0);
console.log(`Copia: ${path.basename(archivoCopia)} (${copia.fecha || '?'}) · ${jobs.length} rótulos · ${total} fotogramas a ${+(fps[0] / fps[1]).toFixed(3)} fps · ${ANCHO} px de ancho`);
console.log(`Salida: ${SALIDA}`);
for (const j of jobs) console.log(`  ${j.id}  ←  «${j.nombre}» (${j.doc.dur} s, ${nFot(j)} fotogramas)`);
if (O.lista) process.exit(0);

/* ---------- compilar la página con el Vite de la app ---------- */
const DIST = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-rotulos-'));
const { build } = await import('vite');
await build({
  configFile: false, root: AQUI, base: './', logLevel: 'error', publicDir: false,
  resolve: { alias: { '@app': path.join(APP, 'src') } },
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  build: { outDir: DIST, emptyOutDir: true, rollupOptions: { input: path.join(AQUI, 'exportar.html') } },
});

/* ---------- limpiar lo que dejó una exportación anterior de estos mismos rótulos ---------- */
if (FORMATO === 'mov') { fs.mkdirSync(SALIDA, { recursive: true }); for (const j of jobs) { const f = path.join(SALIDA, j.id + '.mov'); if (fs.existsSync(f)) { fs.rmSync(f + '.anterior', { force: true }); fs.renameSync(f, f + '.anterior'); } } } // se rehace con el mismo nombre (DaVinci lo reenlaza solo); la versión anterior se quita al acabar
else for (const j of jobs) {
  const dir = path.join(SALIDA, j.id);
  fs.mkdirSync(dir, { recursive: true });
  const re = new RegExp('^' + j.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '_\\d{5}\\.png$');
  for (const f of fs.readdirSync(dir)) if (re.test(f)) fs.unlinkSync(path.join(dir, f));
}

/* ---------- servidor local + navegadores sin ventana ---------- */
const reparto = Array.from({ length: Math.min(NW, jobs.length) }, () => ({ jobs: [], dur: 0 }));
for (const j of [...jobs].sort((a, b) => b.doc.dur - a.doc.dur)) { const w = reparto.reduce((a, b) => (b.dur < a.dur ? b : a)); w.jobs.push(j); w.dur += j.doc.dur; }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const PUBLICO = fs.existsSync(path.join(APP, 'dist', 'fonts.css')) ? path.join(APP, 'dist') : path.join(APP, 'public');
const t0 = Date.now(), seg = () => Math.round((Date.now() - t0) / 1000), procs = [], perfiles = [];
let hechos = 0, fin = 0, marcos = 0;
let saliendo = false;
async function salir(code) {
  if (saliendo) return; saliendo = true;
  for (const p of procs) try { p.kill(); } catch (e) { /* ya cerrado */ }
  if (movs) await movs.cerrar(); // lo que estuviera a medias se borra
  if (FORMATO === 'mov') for (const j of jobs) { const f = path.join(SALIDA, j.id + '.mov'), a = f + '.anterior'; try { if (fs.existsSync(a)) { if (fs.existsSync(f)) fs.rmSync(a); else fs.renameSync(a, f); } } catch (e) { console.error(`No he podido quitar ${a}: ${e.message}`); } }
  setTimeout(() => {
    for (const d of [DIST, ...perfiles]) try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* lo limpia el sistema */ }
    process.exit(code);
  }, 800);
}
const movs = FORMATO === 'mov' ? servicio({ ffmpeg: () => findFfmpeg().ffmpeg, carpeta: () => SALIDA, max: NW, alTerminar: r => { marcos += r.fotogramas; } }) : null;
process.stdin.on('error', () => {}).on('data', d => { if (/cancelar/.test(String(d))) { console.error('Exportación cancelada.'); salir(1); } }); process.stdin.unref?.(); // el conector la para así
const server = http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  if (rel === 'ajustes.js') { s.writeHead(200, { 'Content-Type': MIME['.js'] }).end(require('../../servidor/ajustes.cjs').paraLaPagina(APP)); return; } // la marca de quien la usa
  if (movs && q.method === 'POST' && rel.startsWith('api/mov/')) { movs(q, s, rel.slice(8), u.searchParams).catch(e => { console.error(e.message); s.destroy(); }); return; }
  if (q.method === 'POST') {
    const trozos = []; q.on('data', d => trozos.push(d)); q.on('end', () => {
      const body = Buffer.concat(trozos);
      if (rel === 'marco') {
        const id = u.searchParams.get('id'), f = +u.searchParams.get('f');
        if (!jobs.some(j => j.id === id)) { s.writeHead(400).end(); return; }
        fs.writeFileSync(path.join(SALIDA, id, `${id}_${String(f).padStart(5, '0')}.png`), body);
        if (++marcos % 1000 === 0) console.log(`  … ${marcos}/${total} fotogramas (${seg()} s)`);
      } else if (rel === 'hecho') {
        hechos++; console.log(`HECHO ${u.searchParams.get('id')} · ${u.searchParams.get('n')} fotogramas ${u.searchParams.get('w')}×${u.searchParams.get('h')} ${u.searchParams.get('extra') ? ' · ' + u.searchParams.get('extra') : ''} (${hechos}/${jobs.length}, ${seg()} s)`);
      } else if (rel === 'fin') {
        if (++fin >= reparto.length) { s.writeHead(204).end(); console.log(`Listo: ${hechos} rótulos, ${marcos} fotogramas en ${seg()} s → ${SALIDA}`); return salir(hechos === jobs.length ? 0 : 1); }
      } else if (rel === 'error') {
        s.writeHead(204).end(); console.error('Error en el navegador: ' + body.toString('utf8')); return salir(1);
      }
      s.writeHead(204).end();
    });
    return;
  }
  if (rel === 'trabajos.json') { s.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(reparto[+u.searchParams.get('w') || 0].jobs)); return; }
  let base = DIST, r = rel || 'exportar.html';
  if (r.startsWith('biblioteca/')) base = APP;
  else if (r === 'fonts.css' || r.startsWith('fonts/') || r.startsWith('bg/')) base = PUBLICO;
  const file = path.normalize(path.join(base, r));
  if (!file.startsWith(path.normalize(base) + path.sep)) { s.writeHead(403).end(); return; }
  fs.readFile(file, (e, data) => { if (e) s.writeHead(404).end(); else s.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' }).end(data); });
});
function navegador() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', la = process.env.LOCALAPPDATA || '';
  const c = [process.env.BEAGU_NAVEGADOR,
    path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'), path.join(la, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(la, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return c.find(p => p && fs.existsSync(p)) || null;
}
const NAV = navegador();
if (!NAV) { console.error('No encuentro Brave, Chrome ni Edge (o indica uno con la variable BEAGU_NAVEGADOR).'); salir(1); }
else server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  console.log(`Pintando con ${path.basename(NAV)} en ${reparto.length} navegador${reparto.length === 1 ? '' : 'es'} sin ventana…`);
  reparto.forEach((r, w) => {
    const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-rotulos-nav-')); perfiles.push(perfil);
    procs.push(spawn(NAV, ['--headless=new', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', `--user-data-dir=${perfil}`, '--window-size=1280,800', `http://127.0.0.1:${port}/exportar.html?w=${w}`], { stdio: 'ignore' }));
  });
});
setTimeout(() => { console.error('Tiempo agotado (3 h).'); salir(1); }, 3 * 3600 * 1000).unref();
