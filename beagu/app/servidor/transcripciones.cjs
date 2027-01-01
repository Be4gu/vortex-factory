'use strict';
/* Transcripciones guardadas (Fase I): la caché que comparten la app (servidor.mjs) y el conector de Claude.
   Cada transcripción de un archivo y un tramo se guarda en app/medios/transcripciones/ como <nombre>-<clave>.json (frases con el segundo de
   cada palabra) y <nombre>-<clave>.srt. La CLAVE identifica el archivo exacto (ruta + tamaño + fecha de modificación), el tramo, el idioma,
   el modelo, el vocabulario propio de Whisper (su hash) y la versión de los tiempos: si el archivo cambia, la clave cambia y la guardada no se reutiliza.
   Además de la clave exacta, una transcripción vale para cualquier tramo que cubra (coverage): `listar` + `huecos` + `palabrasDe`.
   Sin dependencias; todo es síncrono salvo `asegurar` (que llama a Whisper). */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const AL = require('./alucinaciones.cjs'); // P.2: lo que Whisper repite en bucle o inventa se marca `dudoso` al leer

const DIR_REL = 'medios/transcripciones'; // dentro de la carpeta de la app
const r3 = v => Math.round(v * 1000) / 1000;
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const mismaRuta = (a, b) => (process.platform === 'win32' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);
const dirDe = appDir => path.join(appDir, 'medios', 'transcripciones');

/** el archivo exacto: ruta, tamaño y fecha de modificación (ms). Lanza si no existe o no es un archivo. */
function identidad(file) {
  const f = path.resolve(String(file)), st = fs.statSync(f);
  if (!st.isFile()) throw new Error(`«${f}» no es un archivo.`);
  return { file: f, tam: st.size, mtime: Math.round(st.mtimeMs) };
}

/** la clave de una transcripción (10 caracteres): mismo cálculo que ha usado siempre transcribir_medio */
function clave(id, { desde = 0, hasta = 0, idioma = 'es', modelo = '', version = 1, vocab = '' } = {}) {
  // `vocab`: hash del vocabulario propio de Whisper (herramientas/whisper/vocabulario.txt); vacío = sin vocabulario, y entonces la clave es la de siempre
  return crypto.createHash('sha1').update([id.file, id.tam, id.mtime, desde, hasta, idioma, modelo, 'v' + (version || 1), ...(vocab ? ['voc' + vocab] : [])].join('|')).digest('hex').slice(0, 10);
}
function rutas(dir, id, k) {
  const base = path.join(dir, `${slug(path.basename(id.file, path.extname(id.file))) || 'medio'}-${k}`);
  return { json: base + '.json', srt: base + '.srt' };
}
function escribir(file, text) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, file); }

/** Guarda una transcripción (lo que devuelve Whisper) con su clave y la identidad del archivo al principio del .json
 *  (así `listar` las reconoce leyendo solo la cabecera). Devuelve las rutas. */
function guardar(dir, id, k, r, { version = 1, aSrt = null } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const rt = rutas(dir, id, k), { version: _v, archivo: _a, clave: _c, ...resto } = r;
  escribir(rt.json, JSON.stringify({ archivo: id.file, clave: k, tam: id.tam, mtime: id.mtime, version, idioma: r.idioma, modelo: r.modelo, duracion: r.duracion, desde: r.desde || 0, ...resto }, null, 1));
  if (aSrt) escribir(rt.srt, aSrt(r.frases || []));
  return rt;
}

/** los datos de la cabecera de un .json (sin leerlo entero: lleva miles de palabras) */
function cabecera(jsonFile) {
  let txt = '', fd;
  try { fd = fs.openSync(jsonFile, 'r'); const b = Buffer.alloc(4096), n = fs.readSync(fd, b, 0, 4096, 0); txt = b.toString('utf8', 0, n); } catch (e) { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch (e) { /* ya cerrado */ } }
  const str = k => { const m = new RegExp(`"${k}":\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(txt); try { return m ? JSON.parse(m[1]) : undefined; } catch (e) { return undefined; } };
  const num = k => { const m = new RegExp(`"${k}":\\s*(-?[\\d.]+(?:[eE][+-]?\\d+)?)`).exec(txt); return m ? +m[1] : undefined; };
  return { archivo: str('archivo'), idioma: str('idioma'), modelo: str('modelo'), version: num('version'), tam: num('tam'), mtime: num('mtime'), desde: num('desde'), duracion: num('duracion') };
}

/** Las transcripciones guardadas de ESE archivo (misma ruta, tamaño y fecha; las de antes de la Fase I, sin tamaño ni fecha, valen si el archivo
 *  no se ha tocado desde que se hicieron). Filtros opcionales: idioma, version, modelo. -> [{ clave, json, srt, desde, hasta, duracion, idioma, modelo }] */
function listar(dir, id, { idioma = '', version = 0, modelo = '' } = {}) {
  let nombres; try { nombres = fs.readdirSync(dir); } catch (e) { return []; }
  const out = [];
  for (const n of nombres) {
    const m = /-([0-9a-f]{10})\.json$/.exec(n); if (!m) continue;
    const json = path.join(dir, n), h = cabecera(json);
    if (!h || !h.archivo || !mismaRuta(path.resolve(h.archivo), id.file) || !Number.isFinite(h.desde) || !Number.isFinite(h.duracion)) continue;
    if ((idioma && h.idioma !== idioma) || (version && h.version !== version) || (modelo && h.modelo !== modelo)) continue;
    if (h.tam !== undefined && h.mtime !== undefined) { if (h.tam !== id.tam || h.mtime !== id.mtime) continue; }
    else { let st; try { st = fs.statSync(json); } catch (e) { continue; } if (id.mtime > st.mtimeMs + 2000 || (h.tam !== undefined && h.tam !== id.tam)) continue; }
    out.push({ clave: m[1], json, srt: json.replace(/\.json$/, '.srt'), desde: h.desde, hasta: r3(h.desde + h.duracion), duracion: h.duracion, idioma: h.idioma, modelo: h.modelo });
  }
  return out.sort((a, b) => a.desde - b.desde || a.hasta - b.hasta);
}
/** lee la transcripción entera de una entrada de `listar`; null si no se puede. Marca como `dudoso` (en la palabra y en la frase) lo que Whisper repite en bucle
 *  o inventa sin voz (P.2): se hace al leer, así que vale también para las transcripciones ya guardadas. `{ dudosos: true }` lo deja tal cual. */
function cargar(e, { dudosos = false } = {}) { try { const r = JSON.parse(fs.readFileSync(e.json, 'utf8')); return r && Array.isArray(r.frases) ? { ...e, r: dudosos ? r : AL.anotar(r) } : null; } catch (err) { return null; } }

/* ---------- tramos: unir, restar ---------- */
function unir(iv, tol = 0) {
  const out = [];
  for (const [a, b] of iv.filter(x => x && Number.isFinite(x[0]) && Number.isFinite(x[1]) && x[1] > x[0]).sort((p, q) => p[0] - q[0])) {
    const u = out[out.length - 1];
    if (u && a <= u[1] + tol) u[1] = Math.max(u[1], b); else out.push([a, b]);
  }
  return out;
}
/** lo que falta de `pedido` ([[desde, hasta]]) que no cubre `cubierto`; se ignora lo menor de `min` s (no cabe una palabra entera) */
function huecos(pedido, cubierto, min = .25) {
  const cu = unir(cubierto), out = [];
  for (const [a, b] of unir(pedido)) {
    let at = a;
    for (const [c, d] of cu) { if (d <= at) continue; if (c >= b) break; if (c > at) out.push([at, c]); at = Math.max(at, d); if (at >= b) break; }
    if (at < b) out.push([at, b]);
  }
  return out.filter(([a, b]) => b - a >= min).map(([a, b]) => [r3(a), r3(b)]);
}
/** ¿alguna entrada cubre entero [a, b]? (con 0,25 s de tolerancia) */
const quienCubre = (entradas, a, b, tol = .25) => entradas.find(e => e.desde <= a + tol && e.hasta >= b - tol) || null;

/** Todas las palabras de varias transcripciones cargadas (en segundos del archivo), cada una una sola vez: donde dos transcripciones se pisan,
 *  la palabra es de la que la tiene más lejos de su borde (mejor contexto, Whisper oye mal lo de los extremos). Ordenadas. */
function palabrasDe(cargadas) {
  const todas = [];
  cargadas.forEach((e, i) => { for (const f of e.r.frases || []) for (const w of f.palabras || []) if (!w.dudoso && Number.isFinite(+w.desde) && Number.isFinite(+w.hasta)) todas.push({ texto: String(w.texto), desde: +w.desde, hasta: +w.hasta, e: i }); });
  const dueno = m => { let best = 0, bq = -Infinity; cargadas.forEach((e, i) => { const q = Math.min(m - e.desde, e.hasta - m); if (q > bq) { bq = q; best = i; } }); return best; };
  return todas.filter(w => dueno((w.desde + w.hasta) / 2) === w.e).sort((a, b) => a.desde - b.desde).map(({ e, ...w }) => w);
}
/** ¿traen todas las frases el tiempo de cada palabra? */
const conPalabras = cargadas => cargadas.every(e => (e.r.frases || []).every(f => Array.isArray(f.palabras) && f.palabras.length));

/** resumen de una transcripción guardada para la app (el recurso del panel Medios) */
function resumen(e, r) {
  const fr = (r.frases || []).filter(f => !f.dudoso);
  return { clave: e.clave, archivo: `${DIR_REL}/${path.basename(e.json)}`, desde: e.desde, dur: e.duracion, hasta: e.hasta, idioma: e.idioma || r.idioma, modelo: e.modelo || r.modelo,
    frases: fr.length, palabras: fr.reduce((n, f) => n + (f.palabras ? f.palabras.length : String(f.texto || '').split(/\s+/).filter(Boolean).length), 0),
    ...(r.dudosos && r.dudosos.length ? { dudosos: r.dudosos.length } : {}) };
}

/** Asegura que hay transcripción de los `intervalos` ([[desde, hasta]], segundos del archivo): reutiliza lo guardado y transcribe SOLO lo que falta
 *  (con medio segundo de margen a cada lado, y juntando huecos cercanos). `whisper`: { estado(), transcribir(), VERSION?, aSrt? }.
 *  Devuelve { entradas (cargadas: { ...entrada, r }), nuevas (claves recién hechas), trozos ([[desde, hasta]] transcritos) }. */
async function asegurar({ dir, id, intervalos, dur = 0, idioma = 'es', whisper, aSrt = null, onProgreso = () => {}, signal = null }) {
  const est = whisper.estado(), version = whisper.VERSION || 1, modelo = est.modelo || '', vocab = whisper.vocabulario ? whisper.vocabulario().hash : '';
  const pedido = unir(intervalos.map(([a, b]) => [Math.max(0, a), dur ? Math.min(dur, b) : b]));
  let entradas = listar(dir, id, { idioma, version, modelo });
  const faltan = huecos(pedido, entradas.map(e => [e.desde, e.hasta]));
  const nuevas = [], trozos = [];
  for (const [a, b] of faltan) {
    const p = [Math.max(0, a - .5), dur ? Math.min(dur, b + .5) : b + .5], l = trozos[trozos.length - 1];
    if (l && p[0] - l[1] < 1) l[1] = Math.max(l[1], p[1]); else trozos.push(p);
  }
  if (trozos.length && !est.listo) throw new Error(est.motivo || 'Whisper no está instalado.');
  for (let i = 0; i < trozos.length; i++) {
    const desde = r3(trozos[i][0]), hasta = r3(trozos[i][1]);
    const r = await whisper.transcribir(id.file, { desde, hasta, idioma, signal, onProgreso: (p, m) => onProgreso((i + p) / trozos.length, m) });
    const k = clave(id, { desde, hasta, idioma, modelo, version, vocab });
    guardar(dir, id, k, r, { version, aSrt }); nuevas.push(k);
  }
  if (trozos.length) entradas = listar(dir, id, { idioma, version, modelo });
  return { entradas: entradas.map(cargar).filter(Boolean), nuevas, trozos };
}

/** borra de la caché la transcripción con esa clave (el .json y el .srt); devuelve cuántos archivos ha quitado */
function borrar(dir, k) {
  if (!/^[0-9a-f]{10}$/.test(String(k))) return 0;
  let n = 0;
  for (const f of (() => { try { return fs.readdirSync(dir); } catch (e) { return []; } })()) if (f.endsWith(`-${k}.json`) || f.endsWith(`-${k}.srt`)) { try { fs.unlinkSync(path.join(dir, f)); n++; } catch (e) { /* ya no estaba */ } }
  return n;
}

module.exports = { anotar: AL.anotar, DIR_REL, dirDe, identidad, clave, rutas, guardar, cabecera, listar, cargar, unir, huecos, quienCubre, palabrasDe, conPalabras, resumen, asegurar, borrar, r3, slug };
