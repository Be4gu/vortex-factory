// Beagu Studio - servidor local en Node (solo escucha en este ordenador).
// Hace lo mismo que servidor.ps1 (sirve dist/, inbox/ y biblioteca/, y guarda inbox/proyectos.json) y además:
//  - guarda los vídeos y audios importados en medios/ y convierte con ffmpeg lo que el navegador no abre (.mov HEVC del iPhone);
//  - (H.2) transcribe con Whisper.
// Lo normal es que vaya dentro de Vortex Factory, junto a la pizarra (app/vortex.mjs de Content Factory): entonces BEAGU_VORTEX lleva la versión y aquí no se escucha en ningún puerto.
// Si Node no está o este servidor falla al arrancar, iniciar.cmd arranca servidor.ps1 como siempre.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

const require = createRequire(import.meta.url);
const APP = fs.realpathSync(process.env.BEAGU_CARPETA ? path.resolve(process.env.BEAGU_CARPETA) : path.dirname(fileURLToPath(import.meta.url)));
const WEB = path.join(APP, 'dist');
const MEDIOS = path.join(APP, 'medios');
const PORT = process.env.BEAGU_PUERTO ? Number(process.env.BEAGU_PUERTO) : 47615; // otro puerto solo para probarlo
const URL_APP = `http://localhost:${PORT}/`;
const VORTEX = process.env.BEAGU_VORTEX || '';
const VERSION = 1; // versión de la interfaz /api/ (la app lo comprueba)
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);

// los programas aparte (ffmpeg, Whisper); las pruebas ponen los suyos
const H = process.env.BEAGU_MOTOR_FALSO ? require(path.resolve(process.env.BEAGU_MOTOR_FALSO)) : require('./servidor/herramientas.cjs');
// transcripciones guardadas (la caché que comparte el conector de Claude) y subtítulos de una pista (Fase I)
const TR = require('./servidor/transcripciones.cjs'), SUB = require('./servidor/subtitular.cjs'), WH = require('./servidor/whisper.cjs');
const TRANS_DIR = TR.dirDe(APP);
const TOMAS = require('./servidor/tomas.cjs'); // tomas falsas y muletillas (P.3)
/** 'medios/transcripciones/x.json' -> la entrada para TR.cargar (solo archivos de esa carpeta); null si no vale */
function entradaDeTranscripcion(rel) {
  const f = path.resolve(APP, String(rel || '')), dentro = path.relative(TRANS_DIR, f);
  if (!/\.json$/i.test(f) || dentro.startsWith('..') || path.isAbsolute(dentro) || !fs.existsSync(f)) return null;
  return { json: f };
}
// copias de seguridad automáticas de los proyectos y las fotos (Fase K.6): app/copias/
const COPIAS = require('./servidor/copias.cjs').gestor(APP);
const versionWhisper = () => (H.whisper && H.whisper.VERSION) || 1;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.weba': 'audio/webm',
};
// lo que se puede guardar en medios/ (las fotos se quedan en el navegador)
const EXT_VIDEO = ['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.ogv', '.avi', '.mts', '.m2ts'];
const EXT_AUDIO = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.weba'];
const SIN_COMPILAR = '<!doctype html><meta charset="utf-8"><title>Beagu Studio</title><body style="font:16px system-ui;padding:40px;background:#0c1012;color:#e7eef0"><h1>Falta compilar Beagu Studio</h1><p>Abre una terminal en la carpeta <code>app</code> y ejecuta <code>npm run build</code>. Luego vuelve a abrir el icono.</p>';
const OPEN_ROOTS = new Set(['inbox', 'biblioteca', 'medios', 'copias']); // se leen de la carpeta de la app; todo lo demás sale de dist/

/* ---------- abrir la ventana de la app ---------- */
function abrirApp() {
  if (process.env.BEAGU_SIN_NAVEGADOR) return; // para probar el servidor sin abrir ventanas
  const e = process.env, pf = e.ProgramFiles, pf86 = e['ProgramFiles(x86)'], la = e.LOCALAPPDATA;
  const cands = [
    pf && path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'), pf86 && path.join(pf86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    la && path.join(la, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    pf && path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), pf86 && path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    la && path.join(la, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    pf86 && path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), pf && path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ].filter(Boolean);
  const b = cands.find(c => fs.existsSync(c));
  const lanza = (exe, args) => { try { spawn(exe, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); } catch (err) { /* sin navegador */ } };
  if (b) lanza(b, [`--app=${URL_APP}`, '--window-size=1600,960']); else lanza('cmd', ['/c', 'start', '', URL_APP]);
}

/* ---------- seguridad ---------- */
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);
const ORIGINS = new Set([...HOSTS].map(h => 'http://' + h));
/** solo se atiende a la propia app: ni otro nombre de equipo (DNS rebinding) ni otra web que escriba en el servidor desde el navegador */
function permitido(req) {
  if (!HOSTS.has(String(req.headers.host || '').toLowerCase())) return false;
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  const o = req.headers.origin, sf = req.headers['sec-fetch-site'];
  if (o !== undefined && !ORIGINS.has(String(o).toLowerCase())) return false;
  if (sf !== undefined && sf !== 'same-origin' && sf !== 'none') return false;
  return true;
}
const dentro = (root, file) => { const r = root.endsWith(path.sep) ? root : root + path.sep; return process.platform === 'win32' ? file.toLowerCase().startsWith(r.toLowerCase()) : file.startsWith(r); };
/** ruta del archivo que corresponde a la dirección, o null si no es una ruta limpia dentro de la carpeta */
function resolver(rel) {
  if (rel.includes('\0') || rel.includes('\\') || rel.split('/').some(s => s === '..' || s.includes(':'))) return null; // sin subir de carpeta, sin otras unidades ni flujos de Windows
  const first = rel.split('/')[0].toLowerCase(), root = OPEN_ROOTS.has(first) ? APP : WEB;
  const file = path.resolve(root, rel);
  if (!dentro(root, file)) return null;
  try { const real = fs.realpathSync(file); return dentro(fs.realpathSync(root), real) ? real : null; } catch (e) { return file; } // si no existe, ya dirá 404
}

/* ---------- respuestas ---------- */
const json = (res, code, obj) => { const b = Buffer.from(JSON.stringify(obj)); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); res.end(b); };
const fallo = (res, code, msg) => json(res, code, { error: msg });
const vacio = (res, code) => { res.writeHead(code, { 'Content-Length': 0 }); res.end(); };
async function leerJson(req, max = 100000) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('Petición demasiado grande.'), { code: 413 }); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch (e) { throw Object.assign(new Error('JSON no válido.'), { code: 400 }); }
}

/** manda un archivo (con Range, para que el navegador pueda saltar dentro de un vídeo) */
function mandar(req, res, file, st) {
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const h = { 'Content-Type': type, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
  let start = 0, end = st.size - 1, code = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(end, +m[2]); } else { start = Math.max(0, st.size - +m[2]); }
    if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
    code = 206; h['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  h['Content-Length'] = end - start + 1;
  res.writeHead(code, h);
  if (req.method === 'HEAD') { res.end(); return; }
  const rs = fs.createReadStream(file, { start, end });
  rs.on('error', () => res.destroy());
  res.on('close', () => rs.destroy());
  rs.pipe(res);
}

/* ---------- trabajos largos (conversiones y, en la H.2, transcripciones) ---------- */
const TRABAJOS = new Map();
function nuevoTrabajo(tipo, extra = {}) {
  const id = randomBytes(6).toString('hex'), ctl = new AbortController();
  const t = { id, tipo, estado: 'en curso', progreso: 0, mensaje: '', creado: Date.now(), ctl, ...extra };
  TRABAJOS.set(id, t);
  for (const [k, o] of TRABAJOS) if (o.estado !== 'en curso' && Date.now() - o.creado > 3600e3) TRABAJOS.delete(k); // los viejos ya terminados
  return t;
}
const vistaTrabajo = t => ({ id: t.id, tipo: t.tipo, estado: t.estado, progreso: Math.round(t.progreso * 1000) / 1000, mensaje: t.mensaje, ...(t.estado === 'listo' ? { resultado: t.resultado } : {}), ...(t.estado === 'error' ? { error: t.error } : {}) });
/** ejecuta `fn(t)` en segundo plano; lo que devuelva es el resultado del trabajo */
function lanzar(t, fn) {
  Promise.resolve().then(() => fn(t)).then(r => { if (t.estado === 'en curso') { t.estado = 'listo'; t.progreso = 1; t.resultado = r; } })
    .catch(e => { if (t.ctl.signal.aborted || e.cancelado) { t.estado = 'cancelado'; } else { t.estado = 'error'; t.error = e.message || String(e); log('Trabajo', t.tipo, 'fallido:', t.error.split('\n')[0]); } });
}

/* ---------- API ---------- */
const ID_OK = /^[A-Za-z0-9_-]{4,64}$/;
function estadoServidor() {
  const ff = H.ffmpeg.disponible();
  return { servidor: 'beagu-node', version: VERSION, ffmpeg: ff, brutos: ff || !!VORTEX, ...(VORTEX ? { vortex: VORTEX } : {}), ...(ff ? {} : { ffmpegMotivo: H.ffmpeg.motivo() }), whisper: H.whisper ? H.whisper.estado() : { listo: false, motivo: 'no disponible' } };
}
/** POST /api/medios?id=…&nombre=…&convertir=no|video|audio : el cuerpo es el archivo. Responde con el archivo o con un trabajo de conversión */
async function subirMedio(req, res, q) {
  const id = q.get('id') || '', nombre = q.get('nombre') || '', conv = q.get('convertir') || 'no';
  const ext = path.extname(nombre).toLowerCase();
  const no = (code, msg) => { req.resume(); return fallo(res, code, msg); }; // sin leer el archivo que venía detrás
  if (!ID_OK.test(id)) return no(400, 'Identificador no válido.');
  if (!EXT_VIDEO.includes(ext) && !EXT_AUDIO.includes(ext)) return no(415, 'Solo se guardan vídeos y audios.');
  if (!['no', 'video', 'audio'].includes(conv)) return no(400, 'Conversión no válida.');
  if (conv !== 'no' && !H.ffmpeg.disponible()) return no(501, 'Para convertir falta el motor de vídeo (ffmpeg). Prepáralo en Pizarra › Ajustes › Programas que usa, o instálalo con «winget install Gyan.FFmpeg».');
  fs.mkdirSync(MEDIOS, { recursive: true });
  const final = path.join(MEDIOS, id + (conv === 'video' ? '.mp4' : conv === 'audio' ? '.m4a' : ext));
  if (fs.existsSync(final)) return no(409, 'Ese medio ya existe.');
  const tmp = path.join(MEDIOS, `${id}.${conv === 'no' ? 'subiendo' : 'origen'}${ext}`);
  try { await pipeline(req, fs.createWriteStream(tmp)); }
  catch (e) { fs.rmSync(tmp, { force: true }); return res.destroyed ? undefined : fallo(res, 500, 'No se ha podido guardar el archivo.'); }
  const bytes = fs.statSync(tmp).size;
  if (!bytes) { fs.rmSync(tmp, { force: true }); return fallo(res, 400, 'El archivo está vacío.'); }
  const archivo = 'medios/' + path.basename(final);
  if (conv === 'no') { fs.renameSync(tmp, final); return json(res, 200, { id, archivo, bytes, convertido: false }); }
  const t = nuevoTrabajo('conversion', { mensaje: 'Convirtiendo ' + nombre });
  lanzar(t, async () => {
    const part = final + '.part' + path.extname(final);
    try {
      const info = await H.ffmpeg.sondear(tmp);
      const opts = { dur: info.dur, signal: t.ctl.signal, onProgreso: p => { t.progreso = p; } };
      if (conv === 'video') {
        if (!info.video) throw new Error('Ese archivo no tiene imagen de vídeo.');
        await H.ffmpeg.convertirAMp4(tmp, part, { ...opts, hdr: info.video.hdr });
      } else await H.ffmpeg.convertirAM4a(tmp, part, opts);
      fs.renameSync(part, final);
      return { id, archivo, bytes: fs.statSync(final).size, convertido: true, dur: info.dur };
    } finally { fs.rmSync(tmp, { force: true }); fs.rmSync(part, { force: true }); } // la copia subida y el trozo a medias (los hizo este servidor)
  });
  return json(res, 202, { trabajo: t.id, archivo });
}
/* ---------- micro de doble canal (P.5): ¿L y R son fuentes distintas? y separarlas en dos audios mono ---------- */
const CANALES = new Map(); // 'archivo|tamaño|fecha' -> análisis (el mismo archivo no se vuelve a analizar)
/** GET /api/canales?archivo=medios/… -> { canales, distintos, rmsL, rmsR, difDb, corr, motivo } */
async function canales(res, rel) {
  const file = archivoDeMedios(rel);
  if (!file) return fallo(res, 404, 'Ese archivo no está en la carpeta de medios.');
  if (!H.ffmpeg.disponible() || !H.ffmpeg.canales) return fallo(res, 501, 'Hace falta ffmpeg para mirar los canales del audio.');
  const st = fs.statSync(file), k = `${file}|${st.size}|${st.mtimeMs}`;
  try { if (!CANALES.has(k)) CANALES.set(k, await H.ffmpeg.canales(file)); return json(res, 200, CANALES.get(k)); }
  catch (e) { return fallo(res, 500, e.message || 'No se han podido analizar los canales.'); }
}
/** POST /api/canales/separar { archivo } -> { trabajo }; resultado: { dur, izquierdo: { id, archivo }, derecho: { id, archivo } } (medios/<base>-izq.m4a y -der.m4a) */
async function separarCanales(req, res) {
  const b = await leerJson(req), file = archivoDeMedios(b.archivo);
  if (!file) return fallo(res, 404, 'Ese archivo no está en la carpeta de medios.');
  if (!H.ffmpeg.disponible() || !H.ffmpeg.separarCanales) return fallo(res, 501, 'Para separar los canales falta el motor de vídeo (ffmpeg). Prepáralo en Pizarra › Ajustes › Programas que usa, o instálalo con «winget install Gyan.FFmpeg».');
  const base = path.basename(file, path.extname(file)).replace(/[^\w-]/g, '_').slice(0, 50) || 'medio';
  const sal = lado => ({ id: `${base}-${lado}`, archivo: `medios/${base}-${lado}.m4a`, ruta: path.join(MEDIOS, `${base}-${lado}.m4a`) });
  const izq = sal('izq'), der = sal('der');
  const t = nuevoTrabajo('canales', { mensaje: 'Separando los canales' });
  lanzar(t, async () => {
    const info = await H.ffmpeg.sondear(file);
    if (!info.audio) throw new Error('Ese archivo no tiene audio.');
    if (!fs.existsSync(izq.ruta) || !fs.existsSync(der.ruta)) { // si ya se separó antes, se reutilizan
      const pI = izq.ruta + '.part.m4a', pD = der.ruta + '.part.m4a';
      try { await H.ffmpeg.separarCanales(file, pI, pD, { dur: info.dur, signal: t.ctl.signal, onProgreso: p => { t.progreso = p; } }); fs.renameSync(pI, izq.ruta); fs.renameSync(pD, der.ruta); }
      finally { fs.rmSync(pI, { force: true }); fs.rmSync(pD, { force: true }); }
    }
    return { dur: info.dur, izquierdo: { id: izq.id, archivo: izq.archivo }, derecho: { id: der.id, archivo: der.archivo } };
  });
  return json(res, 202, { trabajo: t.id });
}
/* ---------- efectos de sonido de Epidemic Sound (P.12): app/musica/Epidemic, solo lectura; para usar uno se copia a medios/ ---------- */
const SFX = require('./servidor/sfx.cjs');
const AJ = require('./servidor/ajustes.cjs'), SUENAN = () => { const { efectos, juntos } = AJ.sonidos(APP); return { dir: efectos, solo: !juntos }; };
/** POST /api/sfx/usar { archivo } -> { id, archivo: 'medios/sfx-….mp3', nombre, dur? } (copia el efecto a medios/ si aún no está) */
async function usarSfx(req, res) {
  const b = await leerJson(req), origen = SFX.ruta(SUENAN().dir, b.archivo, SUENAN().solo);
  if (!origen) return fallo(res, 404, 'Ese efecto no está en la biblioteca de sonidos.');
  const d = SFX.destino(path.basename(origen)), final = path.join(MEDIOS, d.archivo);
  try {
    fs.mkdirSync(MEDIOS, { recursive: true });
    if (!fs.existsSync(final)) { const tmp = final + '.copiando'; fs.copyFileSync(origen, tmp); fs.renameSync(tmp, final); }
  } catch (e) { return fallo(res, 500, 'No se ha podido copiar el efecto a la carpeta de medios.'); }
  let dur; try { if (H.ffmpeg.disponible()) dur = Math.round((await H.ffmpeg.sondear(final)).dur * 100) / 100; } catch (e) { /* la app lo mide al decodificarlo */ }
  return json(res, 200, { id: d.id, archivo: 'medios/' + d.archivo, nombre: (SFX.SFX.exec(path.basename(origen)) || [])[1] || d.id, ...(dur ? { dur } : {}) });
}
/* ---------- onda del sonido (N.1): la saca ffmpeg y se guarda en medios/picos/; el navegador no decodifica el vídeo entero para dibujarla ---------- */
/** POST /api/picos { archivo: 'medios/…' } -> { trabajo }; resultado: { tieneAudio, dur?, pps?, mn?, mx?, cache } */
async function picosDe(req, res) {
  const b = await leerJson(req), file = archivoDeMedios(b.archivo);
  if (!file) return fallo(res, 404, 'Ese archivo no está en la carpeta de medios.');
  if (!H.ffmpeg.disponible() || !H.ffmpeg.picos) return fallo(res, 501, 'Hace falta ffmpeg para dibujar la onda del sonido.');
  const st = fs.statSync(file), cache = path.join(MEDIOS, 'picos', path.basename(file).replace(/[^\w.-]/g, '_') + '.json');
  const t = nuevoTrabajo('picos', { mensaje: 'Leyendo el sonido' });
  lanzar(t, async () => {
    try { const c = JSON.parse(fs.readFileSync(cache, 'utf8')); if (c.bytes === st.size && c.mtime === Math.round(st.mtimeMs) && (!c.r.audio || fs.existsSync(path.join(APP, c.r.audio)))) return { ...c.r, cache: true }; } catch (e) { /* no hay o está dañada: se rehace */ }
    let r;
    try { r = { tieneAudio: true, ...(await H.ffmpeg.picos(file, { signal: t.ctl.signal, onProgreso: p => { t.progreso = p; } })) }; }
    catch (e) { if (!e.sinAudio) throw e; r = { tieneAudio: false }; }
    if (r.tieneAudio && H.ffmpeg.extraerAudio && !EXT_AUDIO.includes(path.extname(file).toLowerCase())) { // el sonido de un vídeo, aparte y pequeño, para decodificarlo en el navegador sin leer el vídeo entero
      const rel = 'medios/picos/' + path.basename(cache, '.json') + '.m4a', sal = path.join(APP, rel), part = sal + '.part.m4a';
      try { fs.mkdirSync(path.dirname(sal), { recursive: true }); const info = await H.ffmpeg.sondear(file); await H.ffmpeg.extraerAudio(file, part, { codec: info.audio && info.audio.codec, signal: t.ctl.signal }); fs.renameSync(part, sal); r.audio = rel; }
      catch (e) { if (t.ctl.signal.aborted) throw e; log('No se ha podido sacar el sonido aparte:', (e.message || '').split('\n')[0]); } finally { fs.rmSync(part, { force: true }); }
    }
    try { fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.writeFileSync(cache + '.tmp', JSON.stringify({ bytes: st.size, mtime: Math.round(st.mtimeMs), r })); fs.renameSync(cache + '.tmp', cache); } catch (e) { log('No se ha podido guardar la onda:', e.message); }
    return { ...r, cache: false };
  });
  return json(res, 202, { trabajo: t.id });
}
/* ---------- N.4: copia ligera para el editor, espacio que ocupa medios/ y borrado de lo que ningún proyecto usa ---------- */
/** POST /api/proxy { archivo: 'medios/x.mp4' } -> { trabajo }; resultado: { proxy: 'medios/x.proxy.mp4' | null, motivo? }. Solo si el vídeo pasa de 1920 px por su lado mayor */
async function hacerProxy(req, res) {
  const b = await leerJson(req), file = archivoDeMedios(b.archivo);
  if (!file || path.dirname(file) !== MEDIOS || !EXT_VIDEO.includes(path.extname(file).toLowerCase())) return fallo(res, 404, 'Ese vídeo no está en la carpeta de medios.');
  if (!H.ffmpeg.disponible() || !H.ffmpeg.crearProxy) return fallo(res, 501, 'Para la copia ligera falta el motor de vídeo (ffmpeg). Prepáralo en Pizarra › Ajustes › Programas que usa, o instálalo con «winget install Gyan.FFmpeg».');
  const rel = 'medios/' + path.basename(file, path.extname(file)) + '.proxy.mp4', sal = path.join(APP, rel);
  const t = nuevoTrabajo('proxy', { mensaje: 'Preparando la copia ligera' });
  lanzar(t, async () => {
    if (fs.existsSync(sal)) return { proxy: rel, cache: true };
    const info = await H.ffmpeg.sondear(file);
    if (!info.video || Math.max(info.video.w || 0, info.video.h || 0) <= 1920) return { proxy: null, motivo: 'ya es de 1080p o menos' };
    const part = sal + '.part.mp4';
    try { await H.ffmpeg.crearProxy(file, part, { dur: info.dur, signal: t.ctl.signal, onProgreso: p => { t.progreso = p; } }); fs.renameSync(part, sal); }
    finally { fs.rmSync(part, { force: true }); }
    return { proxy: rel, cache: false, bytes: fs.statSync(sal).size };
  });
  return json(res, 202, { trabajo: t.id });
}
const EN_CURSO = /\.(part|subiendo|origen)(?![a-z])|\.part\./i; // lo que está a medias: ni se cuenta como sobrante ni se toca
/** archivos de medios/ y de medios/picos/ que se pueden borrar, con su tamaño. `otros`: lo demás que pesa medios/ (transcripciones, fotogramas…), que no se ofrece borrar */
function usoMedios() {
  const archivos = []; let otros = 0;
  const leer = (dir, rel, ofrecer) => {
    let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name === 'picos' && rel === 'medios') leer(f, 'medios/picos', true); else leer(f, rel + '/' + e.name, false); continue; }
      let st; try { st = fs.statSync(f); } catch (err) { continue; }
      if (ofrecer && !EN_CURSO.test(e.name) && (rel === 'medios/picos' || EXT_VIDEO.includes(path.extname(e.name).toLowerCase()) || EXT_AUDIO.includes(path.extname(e.name).toLowerCase()))) archivos.push({ archivo: rel + '/' + e.name, bytes: st.size, mtime: Math.round(st.mtimeMs) });
      else otros += st.size;
    }
  };
  leer(MEDIOS, 'medios', true);
  const total = archivos.reduce((n, a) => n + a.bytes, 0) + otros;
  return { carpeta: MEDIOS, total, otros, archivos };
}
/** POST /api/medios/borrar { archivos: ['medios/x.mp4', …] } -> { borrados, bytes, fallos }. Solo borra los archivos de la lista que están en medios/ o en medios/picos/ (nunca carpetas ni otra ruta) */
async function borrarMedios(req, res) {
  const b = await leerJson(req, 400000), lista = Array.isArray(b.archivos) ? b.archivos.slice(0, 5000) : [];
  const ok = new Set(usoMedios().archivos.map(a => a.archivo)); // lo que el servidor ofrece borrar; cualquier otra ruta se ignora
  let borrados = 0, bytes = 0; const fallos = [];
  for (const rel of lista) {
    if (typeof rel !== 'string' || !ok.has(rel)) { fallos.push(String(rel)); continue; }
    const f = archivoDeMedios(rel); if (!f) { fallos.push(rel); continue; }
    try { const n = fs.statSync(f).size; fs.rmSync(f); borrados++; bytes += n; } catch (e) { fallos.push(rel); }
  }
  log(`Medios: borrados ${borrados} archivos (${Math.round(bytes / 1e6)} MB) a petición de la app`);
  return json(res, 200, { borrados, bytes, fallos });
}
/** POST /api/kit-marca { id?, colores: { … }, usuario, … } -> { ok, archivo, archivos }. Guarda el kit de marca que edita el usuario (el mismo formato que su json de docs/marca) en
 *  exportados/kits-de-marca/<id>.json, siempre; y, cuando `id` es 'principal' o falta, también en exportados/kit-de-marca.json (el conector de antes lee de ahí).
 *  `id`: minúsculas, números y guiones. Solo se aceptan colores #RRGGBB, rgba() y un @usuario válidos. */
async function guardarKitMarca(req, res) {
  const b = await leerJson(req, 20000), HEX = /^#[0-9a-f]{6}$/i, RGBA = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\)$/;
  if (!b || typeof b !== 'object' || !b.colores || typeof b.colores !== 'object' || typeof b.usuario !== 'string' || !/^@[\w.]{1,30}$/.test(b.usuario)) return fallo(res, 400, 'El kit de marca no es válido.');
  for (const [k, v] of Object.entries(b.colores)) if (typeof v !== 'string' || !(HEX.test(v) || RGBA.test(v)) || !/^\w{1,20}$/.test(k)) return fallo(res, 400, 'Color no válido: ' + k);
  if (b.id !== undefined && (typeof b.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(b.id))) return fallo(res, 400, 'El id del kit de marca no es válido.');
  const id = b.id || 'principal', dir = path.join(APP, 'exportados'), dirKits = path.join(dir, 'kits-de-marca');
  const destinos = [path.join(dirKits, id + '.json'), ...(id === 'principal' ? [path.join(dir, 'kit-de-marca.json')] : [])];
  for (const a of AJ.leer(APP).marca?.[id]?.alias || []) { const f = path.join(dirKits, path.basename(String(a)) + '.json'); if (fs.existsSync(f)) destinos.push(f); } // con su nombre de antes, para el conector que aún lo lea así
  try {
    fs.mkdirSync(dirKits, { recursive: true });
    for (const f of destinos) { fs.writeFileSync(f + '.tmp', JSON.stringify(b, null, 2) + '\n'); fs.renameSync(f + '.tmp', f); }
  } catch (e) { return fallo(res, 500, 'No se ha podido guardar el kit: ' + e.message); }
  const archivos = destinos.map(f => 'exportados/' + path.relative(dir, f).split(path.sep).join('/'));
  return json(res, 200, { ok: true, archivo: archivos[archivos.length - 1], archivos });
}
/* Whisper tarda (en CPU, del orden del propio vídeo): de una en una, y las demás esperan su turno */
let TURNO = Promise.resolve();
/** ejecuta `fn` en el trabajo `t` cuando le toque el turno; esperando se puede cancelar */
function enCola(t, fn) {
  const antes = TURNO; let libre; const hecho = new Promise(r => { libre = r; }); TURNO = antes.then(() => hecho); // la siguiente espera a que acaben la anterior y esta
  const cancelada = new Promise((_, no) => t.ctl.signal.addEventListener('abort', () => no(Object.assign(new Error('Cancelado.'), { cancelado: true })), { once: true }));
  cancelada.catch(() => {});
  lanzar(t, async () => {
    try { await Promise.race([antes, cancelada]); return await fn(); } finally { libre(); }
  });
}
/** el archivo de medios/ al que se refiere `rel` (o null); no sale de esa carpeta */
function archivoDeMedios(rel) {
  const file = String(rel || '').startsWith('medios/') ? resolver(String(rel)) : null;
  try { return file && fs.statSync(file).isFile() ? file : null; } catch (e) { return null; }
}
const sinWhisper = () => (H.whisper ? H.whisper.estado() : { listo: false, motivo: 'Whisper no está disponible en este servidor.' });
/** POST /api/transcribir { archivo: 'medios/…', desde?, hasta?, idioma?, forzar? } -> { trabajo }; el resultado del trabajo es la transcripción
 *  (+ `cache` y `recurso`: la guardada en medios/transcripciones/, que se reutiliza si el archivo es el mismo; `forzar` la hace otra vez) */
async function transcribir(req, res) {
  const b = await leerJson(req);
  const est = sinWhisper();
  if (!est.listo) return fallo(res, 501, est.motivo || 'Whisper no está instalado.');
  const file = archivoDeMedios(b.archivo);
  if (!file) return fallo(res, 404, 'Ese archivo no está en la carpeta de medios.');
  const num = v => (Number.isFinite(+v) && +v > 0 ? +v : 0), idioma = /^[a-z]{2,3}$|^auto$/.test(String(b.idioma || '')) ? String(b.idioma) : 'es';
  const desde = num(b.desde), hasta = num(b.hasta), version = versionWhisper(), modelo = est.modelo || '';
  const id = TR.identidad(file), k = TR.clave(id, { desde, hasta, idioma, modelo, version, vocab: WH.vocabulario().hash });
  // ya hecha antes (mismo archivo, tramo, idioma y modelo; o una guardada que cubre el tramo): no se vuelve a transcribir
  if (!b.forzar) {
    const lista = TR.listar(TRANS_DIR, id, { idioma, version, modelo }), hit = lista.find(e => e.clave === k) || (hasta > desde ? TR.quienCubre(lista, desde, hasta) : null), c = hit && TR.cargar(hit);
    if (c) { const t = nuevoTrabajo('transcripcion', { mensaje: 'Ya estaba guardada' }); lanzar(t, async () => ({ ...c.r, cache: true, recurso: TR.resumen(c, c.r) })); return json(res, 202, { trabajo: t.id }); }
  }
  const t = nuevoTrabajo('transcripcion', { mensaje: 'En cola' });
  enCola(t, async () => {
    t.mensaje = 'Empezando…';
    const r = await H.whisper.transcribir(file, { desde, hasta, idioma, signal: t.ctl.signal, onProgreso: (p, m) => { t.progreso = p; if (m) t.mensaje = m; } });
    let recurso;
    try {
      TR.guardar(TRANS_DIR, id, k, r, { version, aSrt: WH.aSrt });
      recurso = TR.resumen({ clave: k, json: TR.rutas(TRANS_DIR, id, k).json, desde: r.desde || 0, duracion: r.duracion, hasta: TR.r3((r.desde || 0) + r.duracion), idioma: r.idioma, modelo: r.modelo }, r);
    } catch (e) { log('No se ha podido guardar la transcripción:', e.message); }
    TR.anotar(r); // P.2: lo que Whisper repite en bucle o inventa va marcado `dudoso` (después de guardar: el archivo queda como lo dio Whisper)
    if (recurso && r.dudosos && r.dudosos.length) recurso.dudosos = r.dudosos.length;
    return { ...r, cache: false, ...(recurso ? { recurso } : {}) };
  });
  return json(res, 202, { trabajo: t.id });
}
/** POST /api/subtitular { clips: [{ archivo: 'medios/…', from, start, end, speed?, dur? }], idioma? } -> { trabajo }
 *  Los subtítulos de esos clips (los de una pista del montaje) a tiempo de la línea de tiempo, desde las transcripciones de los medios originales:
 *  usa las guardadas y transcribe solo lo que falta. Resultado: { cues, recursos, nuevas, avisos } */
async function subtitular(req, res) {
  const b = await leerJson(req, 600000);
  const lista = Array.isArray(b.clips) ? b.clips.slice(0, 1000) : [];
  const idioma = /^[a-z]{2,3}$|^auto$/.test(String(b.idioma || '')) ? String(b.idioma) : 'es';
  const clips = [], medios = new Map();
  for (const c of lista) {
    if (!c || ![c.from ?? 0, c.start, c.end].every(v => Number.isFinite(+v)) || !(+c.end > +c.start)) continue;
    const file = archivoDeMedios(c.archivo); if (!file) return fallo(res, 404, `El archivo «${c.archivo}» no está en la carpeta de medios.`);
    if (!medios.has(c.archivo)) medios.set(c.archivo, { file, id: TR.identidad(file), dur: 0 });
    medios.get(c.archivo).dur = Math.max(medios.get(c.archivo).dur, +c.dur > 0 ? +c.dur : 0);
    clips.push({ src: c.archivo, from: +c.from || 0, start: +c.start, end: +c.end, speed: +c.speed > 0 ? +c.speed : 1 });
  }
  if (!clips.length) return fallo(res, 400, 'No hay ningún clip que subtitular.');
  const tramos = SUB.tramosDeClips(clips), pedido = SUB.intervalosPorMedio(tramos);
  const est = sinWhisper(), version = versionWhisper(), modelo = est.modelo || '';
  const falta = [...medios].some(([a, m]) => TR.huecos(pedido.get(a) || [], TR.listar(TRANS_DIR, m.id, { idioma, version, modelo }).map(e => [e.desde, e.hasta])).length);
  if (falta && !est.listo) return fallo(res, 501, est.motivo || 'Whisper no está instalado.');
  const t = nuevoTrabajo('subtitulos', { mensaje: falta ? 'En cola' : 'Montando los subtítulos…' });
  const trabajo = async () => {
    const palabras = new Map(), recursos = [], nuevas = [], avisos = [];
    let i = 0;
    for (const [archivo, m] of medios) {
      const base = i++ / medios.size, span = 1 / medios.size;
      const a = await TR.asegurar({ dir: TRANS_DIR, id: m.id, intervalos: pedido.get(archivo) || [], dur: m.dur, idioma, whisper: H.whisper || sinWhisper(), aSrt: WH.aSrt, signal: t.ctl.signal,
        onProgreso: (p, msg) => { t.progreso = (base + p * span) * .97; if (msg) t.mensaje = msg; } });
      palabras.set(archivo, TR.palabrasDe(a.entradas));
      if (!TR.conPalabras(a.entradas)) avisos.push(`«${path.basename(m.file)}»: alguna transcripción no trae el tiempo de cada palabra.`);
      const usa = e => (pedido.get(archivo) || []).some(([x, y]) => e.desde < y && e.hasta > x);
      for (const e of a.entradas.filter(usa)) { recursos.push({ medio: archivo, ...TR.resumen(e, e.r), nueva: a.nuevas.includes(e.clave) }); }
      nuevas.push(...a.nuevas);
    }
    t.mensaje = 'Montando los subtítulos…';
    const { cues } = SUB.subtitular(clips, src => palabras.get(src) || []);
    return { cues, recursos, nuevas, avisos, tramos: tramos.length, palabras: cues.reduce((n, c) => n + c.palabras.length, 0) };
  };
  if (falta) enCola(t, trabajo); else lanzar(t, trabajo);
  return json(res, 202, { trabajo: t.id });
}
/* ---------- carpetas del canal por vídeo (O.11): lo que exporta la app va a la carpeta de vídeos, «AAAA-MM Tema»\… en vez de a Descargas ---------- */
const CANAL = require('./servidor/canal.cjs');
const CANAL_ACTIVO = path.join(APP, 'exportados', 'canal-activo.json'); // lo escribe también el conector (carpeta_video)
const EXT_CANAL = ['.mp4', '.webm', '.mov', '.png', '.jpg', '.jpeg', '.gif', '.zip', '.srt', '.txt', '.fcpxml', '.drt'];
const vistaVideo = v => ({ nombre: v.nombre, mes: v.mes, tema: v.tema });
/** GET /api/canal -> { canal: true, raiz, existe, videos: [{ nombre, mes, tema }], activo: nombre | null } */
function canalEstado(res) {
  const raiz = CANAL.raiz(), existe = CANAL.existe(raiz), videos = existe ? CANAL.listarVideos(raiz) : [], a = CANAL.leerActivo(CANAL_ACTIVO);
  const activo = a && videos.find(v => v.ruta.toLowerCase() === String(a.ruta).toLowerCase());
  return json(res, 200, { canal: true, raiz, existe, videos: videos.map(vistaVideo), activo: activo ? activo.nombre : null });
}
/** POST /api/canal/crear { tema, fecha? } -> { video: { nombre, mes, tema }, creada, ruta } (crea la carpeta con sus siete subcarpetas; la raíz también si hace falta) */
async function canalCrear(req, res) {
  const b = await leerJson(req);
  try { const v = CANAL.crearVideo(CANAL.raiz(), { tema: b.tema, fecha: b.fecha }); return json(res, 200, { video: vistaVideo(v), creada: v.creada, ruta: v.ruta }); }
  catch (e) { return fallo(res, 400, e.message || 'No se ha podido crear la carpeta.'); }
}
/** POST /api/canal/guardar?destino=<nombre de la carpeta del vídeo | @shorts>&tipo=short|miniatura|final|overlay|…&nombre=<archivo> (el cuerpo es el archivo)
 *  -> { ruta, carpeta, archivo }. Nunca pisa un archivo: si existe, añade -2, -3… */
async function canalGuardar(req, res, q) {
  const no = (code, msg) => { req.resume(); return fallo(res, code, msg); };
  const destino = String(q.get('destino') || ''), tipo = String(q.get('tipo') || '').toLowerCase(), nombre = CANAL.limpiarNombre(path.basename(String(q.get('nombre') || '').replace(/\\/g, '/')));
  const ext = path.extname(nombre).toLowerCase(), raiz = CANAL.raiz();
  if (!nombre || !EXT_CANAL.includes(ext)) return no(415, `Ese tipo de archivo no se guarda en el canal (${EXT_CANAL.join(' ')}).`);
  if (!CANAL.existe(raiz)) return no(409, `No existe la carpeta del canal «${raiz}».`);
  let video = null;
  if (destino !== '@shorts') { video = CANAL.listarVideos(raiz).find(v => v.nombre === destino) || null; if (!video) return no(404, 'Esa carpeta de vídeo no existe.'); }
  const t = destino === '@shorts' ? 'short' : tipo;
  if (!CANAL.TIPOS[t]) return no(400, 'Tipo de archivo no válido.');
  let d; try { d = CANAL.destino(raiz, video, t); } catch (e) { return no(400, e.message); }
  if (!d) return no(400, 'Los shorts sueltos solo admiten shorts.');
  fs.mkdirSync(d.dir, { recursive: true });
  const base = path.basename(nombre, ext), l = CANAL.libre(d.dir, base, ext), tmp = l.file + '.subiendo';
  try { await pipeline(req, fs.createWriteStream(tmp)); }
  catch (e) { fs.rmSync(tmp, { force: true }); return res.destroyed ? undefined : fallo(res, 500, 'No se ha podido guardar el archivo.'); }
  if (!fs.statSync(tmp).size) { fs.rmSync(tmp, { force: true }); return fallo(res, 400, 'El archivo está vacío.'); }
  const final = CANAL.libre(d.dir, base, ext).file; // por si otro se coló mientras tanto
  fs.renameSync(tmp, final);
  return json(res, 200, { ruta: final, carpeta: d.dir, archivo: path.basename(final) });
}
/* ---------- brutos separados y guion de montaje (pestaña Brutos): la lógica está en servidor/brutos.cjs y servidor/guion.cjs ---------- */
const BRUTOS = require('./servidor/brutos.cjs'), GUION = require('./servidor/guion.cjs'), DAVINCI = require('./servidor/davinci.cjs'), VOZ = require('./servidor/voz.cjs');
const REVISAR = require('./servidor/revisar.cjs'), revisarVideo = (H.revision && H.revision.revisar) || REVISAR.revisar;
const separarBrutos = (H.brutos && H.brutos.separar) || BRUTOS.separar; // las pruebas ponen el suyo
/** escucha dónde hay voz en los brutos ya transcritos, para cortar en los silencios. Solo una vez por ficha y arranque; no hace esperar a nadie */
const OIDAS = new Set(), oirBrutos = f => { const l = [...f.clips.filter(c => c.transcrito && c.existe), ...(f.audios || []).filter(a => a.transcrito)].map(c => path.join(f.carpeta, c.nombre)), k = `${f.id}|${l.length}`; if (OIDAS.has(k)) return null; OIDAS.add(k); return VOZ.asegurar(APP, l).catch(() => 0); };
const fichaBrutos = id => { const f = BRUTOS.leer(APP, id, { version: versionWhisper() }); return { ...f, tipos: BRUTOS.TIPOS, efectos: GUION.EFECTOS, transiciones: GUION.TRANSICIONES }; };
/** GET /api/brutos -> { fichas, videos: [{ nombre, brutos (cuántos), ficha (id o null) }] } · GET /api/brutos/ficha?id= · GET /api/brutos/video?id=&clip= (para verlo)
 *  («finales»: cuántos vídeos hay en su «03 Final», para el revisor)
 *  POST /api/brutos/separar { video | id } y /api/brutos/transcribir { id } -> { trabajo } · POST /api/brutos/cambiar { id, cambios } · /api/brutos/trozo { id, trozo: { id?, clip, de, a, acorta?, quitar? } } · /api/brutos/guion { id, elegido?, quitar? } · /api/brutos/davinci { id } -> lo de davinci.preparar */
async function brutos(req, res, orden, q) {
  const id = q.get('id') || '';
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (!orden) {
      const fichas = BRUTOS.fichas(APP), raiz = CANAL.raiz();
      const videos = [...CANAL.listarShorts(raiz).reverse(), ...CANAL.listarVideos(raiz)].map(v => { const dir = CANAL.brutosDe(v); let n = 0; try { n = BRUTOS.videosDe(dir).length; } catch (e) { /* sin brutos */ } const f = BRUTOS.fichaDe(dir).id; let fin = 0; if (!v.corto) try { fin = fs.readdirSync(path.join(v.ruta, CANAL.SUBCARPETAS.final)).filter(x => /\.(mp4|mov|mkv|m4v|webm)$/i.test(x)).length; } catch (e) { /* sin vídeo final */ } return { nombre: v.nombre, brutos: n, ficha: fichas.some(x => x.id === f) ? f : null, finales: fin }; }).filter(v => v.brutos || v.ficha || v.finales).reverse();
      return json(res, 200, { fichas, videos, raiz });
    }
    if (orden === 'sello') { try { return json(res, 200, { sello: BRUTOS.sello(APP, id) }); } catch (e) { return fallo(res, 404, e.message); } }
    if (orden === 'ficha') { try { const f = fichaBrutos(id); oirBrutos(f); return json(res, 200, f); } catch (e) { return fallo(res, 404, e.message); } }
    if (orden === 'video') { let f = null; try { f = BRUTOS.archivoDe(APP, id, q.get('clip') || ''); } catch (e) { /* ficha que no existe */ } return f ? mandar(req, res, f, fs.statSync(f)) : fallo(res, 404, 'Ese vídeo ya no está en la carpeta de los brutos.'); }
    return fallo(res, 404, 'No existe esa orden.');
  }
  const b = await leerJson(req, 400000);
  if (orden === 'separar') {
    let dir = null;
    if (b.id) { const f = BRUTOS.fichas(APP).find(x => x.id === b.id); dir = f && f.carpeta; } else { const r = CANAL.raiz(), v = [...CANAL.listarVideos(r), ...CANAL.listarShorts(r)].find(x => x.nombre === b.video); dir = v && CANAL.brutosDe(v); }
    if (!dir || !fs.existsSync(dir)) return fallo(res, 404, 'No encuentro la carpeta de los brutos de ese vídeo.');
    const ya = [...TRABAJOS.values()].find(t => t.tipo === 'brutos' && t.estado === 'en curso' && t.dir === dir); if (ya) return json(res, 202, { trabajo: ya.id });
    const t = nuevoTrabajo('brutos', { mensaje: 'Empezando…', dir });
    lanzar(t, () => separarBrutos(APP, dir, { signal: t.ctl.signal, rehacer: b.rehacer === true, onProgreso: (p, m) => { t.progreso = p; if (m) t.mensaje = m; } }));
    return json(res, 202, { trabajo: t.id });
  }
  let ficha; try { ficha = fichaBrutos(String(b.id || '')); } catch (e) { return fallo(res, 404, e.message); }
  if (orden === 'cambiar') return json(res, 200, { cambiados: BRUTOS.cambiar(APP, ficha.id, b.cambios) });
  if (orden === 'trozo') { try { return json(res, 200, { trozos: BRUTOS.trozo(APP, ficha.id, b.trozo) }); } catch (e) { return fallo(res, 400, e.message); } }
  if (orden === 'guion') { try { return json(res, 200, { guion: GUION.editar(APP, ficha.id, b) }); } catch (e) { return fallo(res, 400, e.message); } }
  if (orden === 'davinci') { try { return json(res, 200, await DAVINCI.preparar(APP, ficha.id, { version: versionWhisper() })); } catch (e) { return fallo(res, 400, e.message); } }
  if (orden === 'transcribir') {
    const est = sinWhisper(); if (!est.listo) return fallo(res, 501, est.motivo || 'Whisper no está instalado.');
    const ya = [...TRABAJOS.values()].find(t => t.tipo === 'brutos-voz' && t.estado === 'en curso' && t.ficha === ficha.id); if (ya) return json(res, 202, { trabajo: ya.id });
    const lista = ficha.sinTranscribir, dur = n => ([...ficha.clips, ...(ficha.audios || [])].find(c => c.nombre === n) || {}).dur || 0, total = lista.reduce((s, n) => s + dur(n), 0) || 1, t = nuevoTrabajo('brutos-voz', { mensaje: 'En cola', ficha: ficha.id });
    enCola(t, async () => {
      let hecho = 0; const errores = [];
      for (const [i, n] of lista.entries()) {
        const f = BRUTOS.archivoDe(APP, ficha.id, n); if (!f) continue;
        try { await TR.asegurar({ dir: TRANS_DIR, id: TR.identidad(f), intervalos: [[0, dur(n)]], dur: dur(n), whisper: { ...H.whisper, VERSION: versionWhisper(), vocabulario: WH.vocabulario }, aSrt: WH.aSrt, signal: t.ctl.signal, onProgreso: p => { t.progreso = (hecho + p * dur(n)) / total; t.mensaje = `Escuchando ${i + 1} de ${lista.length}`; } }); }
        catch (e) { if (t.ctl.signal.aborted) throw e; errores.push(`${n}: ${String(e.message).split('\n')[0]}`); }
        hecho += dur(n);
      }
      t.mensaje = 'Buscando los silencios'; await oirBrutos(fichaBrutos(ficha.id));
      return { hechos: lista.length - errores.length, errores };
    });
    return json(res, 202, { trabajo: t.id });
  }
  return fallo(res, 404, 'No existe esa orden.');
}
/* ---------- revisor del vídeo terminado: la lógica está en servidor/revisar.cjs ----------
 * GET /api/revision?video= -> { finales } (los de su «03 Final») · GET /api/revision/informe?id= · GET /api/revision/video?id= (para verlo)
 * POST /api/revision/revisar { video, archivo } y /api/revision/escuchar { id } -> { trabajo } */
async function revision(req, res, orden, q) {
  const deVideo = n => CANAL.listarVideos(CANAL.raiz()).find(v => v.nombre === n), leer = id => REVISAR.informe(APP, id, { version: versionWhisper() });
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (!orden) { const v = deVideo(q.get('video') || ''); return v ? json(res, 200, { finales: REVISAR.finales(APP, path.join(v.ruta, CANAL.SUBCARPETAS.final)) }) : fallo(res, 404, 'Ese vídeo no está en la carpeta del canal.'); }
    let r; try { r = leer(q.get('id') || ''); } catch (e) { return fallo(res, 404, e.message); }
    if (orden === 'informe') return json(res, 200, r);
    if (orden === 'video') return r.existe ? mandar(req, res, r.archivo, fs.statSync(r.archivo)) : fallo(res, 404, 'Ese vídeo ya no está en su carpeta.');
    return fallo(res, 404, 'No existe esa orden.');
  }
  const b = await leerJson(req, 20000);
  if (orden === 'revisar') {
    const v = deVideo(b.video), f = v && REVISAR.finales(APP, path.join(v.ruta, CANAL.SUBCARPETAS.final)).find(x => x.archivo === b.archivo); if (!f) return fallo(res, 404, 'Ese vídeo no está en «03 Final».');
    const ya = [...TRABAJOS.values()].find(t => t.tipo === 'revision' && t.estado === 'en curso' && t.rev === f.id); if (ya) return json(res, 202, { trabajo: ya.id });
    const t = nuevoTrabajo('revision', { mensaje: 'Empezando…', rev: f.id }); lanzar(t, () => revisarVideo(APP, path.join(v.ruta, CANAL.SUBCARPETAS.final, f.archivo), { signal: t.ctl.signal, onProgreso: (p, m) => { t.progreso = p; if (m) t.mensaje = m; } }));
    return json(res, 202, { trabajo: t.id });
  }
  if (orden === 'escuchar') {
    let r; try { r = leer(String(b.id || '')); } catch (e) { return fallo(res, 404, e.message); } if (!r.existe) return fallo(res, 404, 'Ese vídeo ya no está en su carpeta.');
    const est = sinWhisper(); if (!est.listo) return fallo(res, 501, est.motivo || 'Whisper no está instalado.');
    const ya = [...TRABAJOS.values()].find(t => t.tipo === 'revision-voz' && t.estado === 'en curso' && t.rev === r.id); if (ya) return json(res, 202, { trabajo: ya.id });
    const t = nuevoTrabajo('revision-voz', { mensaje: 'En cola', rev: r.id });
    enCola(t, async () => { await TR.asegurar({ dir: TRANS_DIR, id: TR.identidad(r.archivo), intervalos: [[0, r.dur]], dur: r.dur, whisper: { ...H.whisper, VERSION: versionWhisper(), vocabulario: WH.vocabulario }, aSrt: WH.aSrt, signal: t.ctl.signal, onProgreso: p => { t.progreso = p; t.mensaje = 'Escuchando lo que dices'; } }); return { id: r.id }; });
    return json(res, 202, { trabajo: t.id });
  }
  return fallo(res, 404, 'No existe esa orden.');
}
async function api(req, res, url) {
  const ruta = url.pathname.replace(/\/+$/, '');
  if (ruta === '/api/estado' && req.method === 'GET') return json(res, 200, estadoServidor());
  if (ruta === '/api/medios' && req.method === 'POST') return subirMedio(req, res, url.searchParams);
  if (ruta === '/api/canal' && req.method === 'GET') return canalEstado(res);
  if (ruta === '/api/canal/crear' && req.method === 'POST') return canalCrear(req, res);
  if (ruta === '/api/canal/guardar' && req.method === 'POST') return canalGuardar(req, res, url.searchParams);
  if (ruta === '/api/brutos' || ruta.startsWith('/api/brutos/')) return brutos(req, res, ruta.slice(12), url.searchParams);
  if (ruta === '/api/revision' || ruta.startsWith('/api/revision/')) return revision(req, res, ruta.slice(14), url.searchParams);
  let m = /^\/api\/trabajos\/([0-9a-f]{12})$/.exec(ruta);
  if (m && req.method === 'GET') { const t = TRABAJOS.get(m[1]); return t ? json(res, 200, vistaTrabajo(t)) : fallo(res, 404, 'No existe ese trabajo.'); }
  m = /^\/api\/trabajos\/([0-9a-f]{12})\/cancelar$/.exec(ruta);
  if (m && req.method === 'POST') { const t = TRABAJOS.get(m[1]); if (!t) return fallo(res, 404, 'No existe ese trabajo.'); t.ctl.abort(); return json(res, 200, { ok: true }); }
  if (ruta === '/api/proxy' && req.method === 'POST') return hacerProxy(req, res);
  if (ruta === '/api/medios/uso' && req.method === 'GET') return json(res, 200, usoMedios());
  if (ruta === '/api/medios/borrar' && req.method === 'POST') return borrarMedios(req, res);
  if (ruta === '/api/picos' && req.method === 'POST') return picosDe(req, res);
  if (ruta === '/api/transcribir' && req.method === 'POST') return transcribir(req, res);
  if (ruta === '/api/subtitular' && req.method === 'POST') return subtitular(req, res);
  if (ruta === '/api/sfx' && req.method === 'GET') return json(res, 200, { efectos: SFX.listar(SUENAN().dir, url.searchParams.get('q') || '', 200, SUENAN().solo), hay: fs.existsSync(SUENAN().dir) });
  if (ruta === '/api/sfx/oir' && (req.method === 'GET' || req.method === 'HEAD')) { // para escucharlo antes de elegirlo
    const f = SFX.ruta(SUENAN().dir, url.searchParams.get('archivo'), SUENAN().solo); if (!f) return fallo(res, 404, 'Ese efecto no está en la biblioteca de sonidos.');
    return mandar(req, res, f, fs.statSync(f));
  }
  if (ruta === '/api/sfx/usar' && req.method === 'POST') return usarSfx(req, res);
  if (ruta === '/api/canales' && req.method === 'GET') return canales(res, url.searchParams.get('archivo'));
  if (ruta === '/api/canales/separar' && req.method === 'POST') return separarCanales(req, res);
  if (ruta === '/api/transcripciones/leer' && req.method === 'GET') { // una guardada, con lo dudoso marcado (P.2) y las tomas falsas detectadas (P.3)
    const e = entradaDeTranscripcion(url.searchParams.get('archivo')), c = e && TR.cargar(e);
    return c ? json(res, 200, { ...c.r, tomas: TOMAS.detectarEnTranscripcion(c.r) }) : fallo(res, 404, 'Esa transcripción ya no está en la carpeta de medios.');
  }
  if (ruta === '/api/transcripciones/borrar' && req.method === 'POST') { const b = await leerJson(req); return json(res, 200, { borrados: TR.borrar(TRANS_DIR, b.clave) }); } // quitar una transcripción guardada (el .json y el .srt)
  if (ruta === '/api/kit-marca' && req.method === 'POST') return guardarKitMarca(req, res);
  return fallo(res, 404, 'No existe esa orden.');
}

/* ---------- copias de seguridad ---------- */
/** PUT copias/AAAA-MM-DD_HHMM.json (una instantánea) o PUT copias/imagenes/<id>.png|bin (una imagen, una sola vez): el cuerpo llega a un
 *  archivo temporal, se comprueba y recién entonces se pone en su sitio. Tras cada instantánea se aplica la retención (servidor/copias.cjs) */
async function ponerCopia(req, res, d, len) {
  if (!(len > 0 && len <= d.max)) { req.resume(); return vacio(res, 403); }
  if (d.tipo === 'imagen' && COPIAS.existe(d)) { req.resume(); return vacio(res, 204); } // las imágenes no cambian: ya estaba
  let tmp = '';
  try {
    tmp = COPIAS.temporal(d);
    let n = 0;
    const tope = new Transform({ transform(c, _e, cb) { n += c.length; cb(n > d.max ? Object.assign(new Error('Demasiado grande.'), { code: 413 }) : null, c); } });
    await pipeline(req, tope, fs.createWriteStream(tmp));
    if (n !== len) return vacio(res, 400); // llegó a medias
    const r = COPIAS.confirmar(d, tmp);
    if (!r.ok) return fallo(res, 400, r.error);
    if (d.tipo === 'copia') log(`Copia de seguridad ${d.nombre}` + (r.podado && (r.podado.copias.length || r.podado.imagenes.length) ? ` (quitadas ${r.podado.copias.length} copias y ${r.podado.imagenes.length} imágenes viejas)` : ''));
    return vacio(res, 204);
  } catch (e) { return res.destroyed ? undefined : vacio(res, e.code === 413 ? 413 : 500); }
  finally { if (tmp) fs.rmSync(tmp, { force: true }); } // si todo fue bien ya se renombró y no queda nada
}

/* ---------- servidor ---------- */
async function atender(req, res) {
  if (!permitido(req)) return vacio(res, 403);
  let url, rel;
  try { url = new URL(req.url, URL_APP); rel = decodeURIComponent(url.pathname).replace(/^\/+/, ''); } catch (e) { return vacio(res, 400); }
  if (rel.startsWith('api/')) {
    try { return await api(req, res, url); }
    catch (e) { if (!res.headersSent) return fallo(res, e.code === 413 || e.code === 400 ? e.code : 500, e.message); res.destroy(); return; }
  }
  // lo único que se puede escribir: la lista de proyectos para el conector de Claude (como mucho 300 KB) y las copias de seguridad de copias/
  if (req.method === 'PUT') {
    const len = Number(req.headers['content-length'] || 0);
    const cop = COPIAS.destino(rel);
    if (cop) return ponerCopia(req, res, cop, len);
    if (rel !== 'inbox/proyectos.json' || !(len > 0 && len <= 300000)) { req.resume(); return vacio(res, 403); }
    try {
      const dir = path.join(APP, 'inbox'); fs.mkdirSync(dir, { recursive: true });
      const tmp = path.join(dir, 'proyectos.json.tmp'), parts = []; let n = 0;
      for await (const c of req) { n += c.length; if (n > 300000) return vacio(res, 403); parts.push(c); }
      fs.writeFileSync(tmp, Buffer.concat(parts)); fs.renameSync(tmp, path.join(dir, 'proyectos.json'));
      return vacio(res, 204);
    } catch (e) { return vacio(res, 500); }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return vacio(res, 405);
  if (rel === 'copias/indice.json') return json(res, 200, COPIAS.indice()); // no es un archivo: la lista de copias, calculada al pedirla (la app la lee al abrir «Restaurar copia…»)
  if (rel === 'ajustes.js') { const b = Buffer.from(AJ.paraLaPagina(APP)); res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); return res.end(b); } // la marca y los sonidos de quien la usa
  if (rel === '') rel = 'index.html';
  const file = resolver(rel);
  let st = null; try { st = file && fs.statSync(file); } catch (e) { /* no existe */ }
  if (file && st && st.isFile()) return mandar(req, res, file, st);
  if (rel === 'index.html') { // sin compilar todavía: se explica en la propia ventana en lugar de dar un error en blanco
    const b = Buffer.from(SIN_COMPILAR); res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': b.length }); return res.end(b);
  }
  return vacio(res, 404);
}

export const alRecibir = (req, res) => { atender(req, res).catch(() => { try { res.headersSent ? res.destroy() : vacio(res, 500); } catch (e) { /* conexión cerrada */ } }); };
/** ¿hay algo a medias (una transcripción, una conversión…)? */
export const trabajando = () => [...TRABAJOS.values()].some(t => t.estado === 'en curso');
if (!VORTEX) solo();
function solo() {
  const server = http.createServer(alRecibir);
  server.requestTimeout = 0; server.timeout = 0; server.keepAliveTimeout = 5000; // subir un vídeo grande puede tardar
  let escuchando = 0;
  const ocupado = () => { log('Beagu Studio ya está abierto en el puerto ' + PORT + ': abro la ventana.'); abrirApp(); setTimeout(() => process.exit(0), 300); };
  server.on('error', e => {
    if (e.code === 'EADDRINUSE' && !escuchando) return ocupado();
    console.error('El servidor ha fallado:', e.message); if (!escuchando) process.exit(2);
  });
  // solo en este ordenador: IPv4 y, si hay, también IPv6 (el navegador puede resolver «localhost» a cualquiera de los dos)
  server.listen(PORT, '127.0.0.1', () => {
    escuchando = 1;
    const v6 = http.createServer(alRecibir); v6.requestTimeout = 0; v6.timeout = 0;
    v6.on('error', () => {}); v6.listen(PORT, '::1');
    process.on('uncaughtException', e => console.error('Error:', e && e.stack || e)); // ya en marcha, un fallo suelto no tira el servidor
    process.on('unhandledRejection', e => console.error('Error:', e && e.stack || e));
    log(`Beagu Studio en ${URL_APP}  (ffmpeg: ${H.ffmpeg.disponible() ? 'sí' : 'no'}${H.whisper ? ', Whisper: ' + (H.whisper.estado().listo ? 'sí' : 'no') : ''})`);
    log('No cierres esta ventana mientras uses Beagu Studio.');
    abrirApp();
  });
}
