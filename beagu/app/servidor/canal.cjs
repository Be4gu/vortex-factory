'use strict';
/* Carpetas del canal por vídeo (Fase O.11).
   La carpeta de los vídeos (la de los ajustes o BEAGU_CANAL_DIR) tiene una carpeta por vídeo largo, «AAAA-MM Tema», con todo lo que lo rodea:
     01 Brutos · 02 DaVinci · 03 Final · 04 Shorts · 05 Miniaturas · 06 Publicación · 07 Overlays
   más Shorts\ (shorts sueltos, sin vídeo largo relacionado), _Recursos\ y _Archivo\.
   Sin dependencias; lo usan el conector (exportaciones), servidor.mjs (diálogo «Guardar en la carpeta del vídeo»). */
const fs = require('node:fs');
const path = require('node:path');

const AJ = require('./ajustes.cjs');
const SUBCARPETAS = { brutos: '01 Brutos', davinci: '02 DaVinci', final: '03 Final', shorts: '04 Shorts', miniaturas: '05 Miniaturas', publicacion: '06 Publicación', overlays: '07 Overlays' };
const ORDEN = Object.keys(SUBCARPETAS);
const SHORTS_SUELTOS = 'Shorts', RECURSOS = '_Recursos', ARCHIVO = '_Archivo';
/** tipo de archivo -> clave de subcarpeta */
const TIPOS = { davinci: 'davinci', short: 'shorts', miniatura: 'miniaturas', fuente: 'miniaturas', fotograma: 'miniaturas', publicacion: 'publicacion', srt: 'publicacion', subtitulos: 'publicacion', premontaje: 'davinci', timeline: 'davinci', drt: 'davinci', final: 'final', overlay: 'overlays', bruto: 'brutos', ruta: 'brutos' };
const RE_VIDEO = /^(\d{4})-(\d{2}) (.+)$/;

const raiz = (env = process.env) => path.resolve(String((env && env.BEAGU_CANAL_DIR) || AJ.carpetaVideos()).trim().replace(/^["']|["']$/g, ''));
const existe = (r = raiz()) => { try { return fs.statSync(r).isDirectory(); } catch (e) { return false; } };

/** texto apto para nombre de carpeta o archivo de Windows (sin <>:"/\|?*, sin puntos ni espacios al final) */
const limpiarNombre = t => String(t == null ? '' : t).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
/** «Ruta Maliciosa» -> «ruta-maliciosa» (sin tildes) */
const slug = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const mesDe = (f = new Date()) => { const d = f instanceof Date ? f : new Date(f); if (Number.isNaN(+d)) throw new Error('Fecha no válida (usa AAAA-MM o AAAA-MM-DD).'); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
/** acepta Date, «2026-02», «2026-02-14» */
function fechaDe(f) {
  if (f == null || f === '') return new Date();
  if (f instanceof Date) return f;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(f).trim());
  if (!m || +m[2] < 1 || +m[2] > 12) throw new Error('«fecha» tiene que ser AAAA-MM o AAAA-MM-DD.');
  return new Date(+m[1], +m[2] - 1, m[3] ? +m[3] : 1);
}

/** [{ nombre, ruta, mes: 'AAAA-MM', tema }] por orden de nombre (las carpetas con «AAAA-MM Tema»; no entran Shorts, _Recursos ni _Archivo) */
function listarVideos(r = raiz()) {
  let ents = []; try { ents = fs.readdirSync(r, { withFileTypes: true }); } catch (e) { return []; }
  return ents.filter(e => e.isDirectory() && RE_VIDEO.test(e.name)).map(e => { const m = RE_VIDEO.exec(e.name); return { nombre: e.name, ruta: path.join(r, e.name), mes: `${m[1]}-${m[2]}`, tema: m[3] }; })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
}
/** Los shorts sueltos que tienen su carpeta, «Shorts\\Cuánto pesa»: [{ nombre: 'Shorts · Cuánto pesa', ruta, corto: true }]. Sus brutos y su voz en off están sueltos en ella, sin subcarpetas. */
function listarShorts(r = raiz()) {
  const dir = path.join(r, SHORTS_SUELTOS); let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; }
  return ents.filter(e => e.isDirectory() && !/^[._]/.test(e.name)).map(e => ({ nombre: `${SHORTS_SUELTOS} · ${e.name}`, ruta: path.join(dir, e.name), tema: e.name, corto: true })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
}
/** la carpeta donde están los brutos de un vídeo o de un short suelto */
const brutosDe = v => (v.corto ? v.ruta : path.join(v.ruta, SUBCARPETAS.brutos));
/** La carpeta de un vídeo por su nombre (entero, sin mayúsculas ni tildes, o parte de él; «2026-02» si es la única de ese mes) o por su ruta; null si no está o hay duda (lanza si hay varias). */
function buscarVideo(texto, r = raiz()) {
  const t = String(texto == null ? '' : texto).trim().replace(/^["']|["']$/g, ''); if (!t) return null;
  const lista = listarVideos(r);
  if (path.isAbsolute(t)) { const abs = path.resolve(t); return lista.find(v => v.ruta.toLowerCase() === abs.toLowerCase()) || null; }
  const n = slug, q = n(t);
  const exacta = lista.filter(v => v.nombre.toLowerCase() === t.toLowerCase() || n(v.nombre) === q);
  if (exacta.length === 1) return exacta[0];
  const parte = lista.filter(v => n(v.nombre).includes(q) || n(v.tema).includes(q));
  if (parte.length === 1) return parte[0];
  if (parte.length > 1) throw new Error(`«${t}» coincide con varias carpetas de vídeo: ${parte.map(v => v.nombre).join(', ')}. Di el nombre completo.`);
  return null;
}
/** crea (o reutiliza) la carpeta «AAAA-MM Tema» con sus siete subcarpetas, y las comunes de la raíz. Nunca borra ni vacía nada. -> { ...video, creada, subcarpetas } */
function crearVideo(r, { tema, fecha } = {}) {
  const t = limpiarNombre(tema); if (!t) throw new Error('Falta «tema»: el nombre del vídeo, p. ej. "Ruta Maliciosa".');
  const nombre = `${mesDe(fechaDe(fecha))} ${t}`, ruta = path.join(r, nombre), creada = !fs.existsSync(ruta);
  for (const k of ORDEN) fs.mkdirSync(path.join(ruta, SUBCARPETAS[k]), { recursive: true });
  for (const c of [SHORTS_SUELTOS, RECURSOS, ARCHIVO]) fs.mkdirSync(path.join(r, c), { recursive: true });
  return { nombre, ruta, mes: nombre.slice(0, 7), tema: t, creada };
}
/** AAAA-MM_tema_tipo[_detalle].ext (todo en minúsculas y con guiones, sin tildes); lo que venga vacío se salta */
function nombreArchivo({ fecha, tema, tipo, detalle, ext } = {}) {
  const base = [mesDe(fechaDe(fecha)), slug(tema), slug(tipo), slug(detalle)].filter(Boolean).join('_');
  return base + (ext ? '.' + String(ext).replace(/^\./, '') : '');
}
/** el tema (en forma de nombre de archivo) de la carpeta de un vídeo */
const temaDe = video => (video ? slug(video.tema) : '');
/** subcarpeta de un tipo de archivo dentro de la carpeta de un vídeo; null si el tipo no existe */
function subcarpeta(video, tipo) {
  const k = TIPOS[String(tipo || '').toLowerCase()] || (SUBCARPETAS[tipo] ? tipo : null);
  return k && video ? path.join(video.ruta, SUBCARPETAS[k]) : null;
}
/** Dónde va un archivo de ese tipo: { dir, video, suelto } o null si no hay dónde (sin vídeo, solo los shorts tienen sitio: Canal\Shorts). No crea nada. */
function destino(r, video, tipo) {
  const t = String(tipo || '').toLowerCase();
  if (video) { const dir = subcarpeta(video, t); if (!dir) throw new Error(`Tipo «${tipo}» desconocido: ${Object.keys(TIPOS).join(', ')}.`); return { dir, video, suelto: false }; }
  if (t === 'short') return { dir: path.join(r, SHORTS_SUELTOS), video: null, suelto: true };
  return null;
}
/** una ruta libre en `dir` para `base`+`ext` (y para cualquier extensión de `tambien`): si existe, base-2, base-3… Nunca pisa. */
function libre(dir, base, ext, tambien = []) {
  const e = '.' + String(ext).replace(/^\./, ''), todas = [e, ...tambien.map(x => '.' + String(x).replace(/^\./, ''))];
  let n = 1, b = base; while (todas.some(x => fs.existsSync(path.join(dir, b + x)))) { n++; b = `${base}-${n}`; }
  return { base: b, file: path.join(dir, b + e), n };
}
/** ¿está `abs` dentro de `r`? */
const dentro = (r, abs) => { const rel = path.relative(r, path.resolve(abs)); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };

/* ---------- el vídeo activo (lo recuerda el conector entre llamadas) ---------- */
function leerActivo(archivo) { try { const j = JSON.parse(fs.readFileSync(archivo, 'utf8')); return j && typeof j.ruta === 'string' ? j : null; } catch (e) { return null; } }
function guardarActivo(archivo, video) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  if (!video) { try { fs.unlinkSync(archivo); } catch (e) { /* ya no estaba */ } return; }
  fs.writeFileSync(archivo, JSON.stringify({ ruta: video.ruta, nombre: video.nombre, desde: new Date().toISOString() }), 'utf8');
}

module.exports = { SUBCARPETAS, ORDEN, TIPOS, SHORTS_SUELTOS, RECURSOS, ARCHIVO, raiz, existe, limpiarNombre, slug, mesDe, fechaDe, listarVideos, listarShorts, brutosDe, buscarVideo, crearVideo, nombreArchivo, temaDe, subcarpeta, destino, libre, dentro, leerActivo, guardarActivo };
