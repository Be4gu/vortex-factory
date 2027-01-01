import { DB } from './db.js';
import { esperarTrabajo, subirMedio } from './servidor.js';

/* ---------- transcribir con Whisper (en el servidor de Node, sin internet) ---------- */
/** @typedef {import('../model/subtitles.js').Frase} Frase */
/** @typedef {{ clave: string, archivo: string, desde: number, dur: number, hasta: number, idioma?: string, modelo?: string, frases: number, palabras: number }} RecursoServidor la transcripción guardada en medios/transcripciones/ */
/** @typedef {{ idioma: string, modelo: string, dispositivo: string, segundosDeProceso: number, duracion: number, desde: number, voz?: [number, number][], frases: Frase[], segmentos: Frase[], cache?: boolean, recurso?: RecursoServidor }} Transcripcion */

/** transcribe un trozo (segundos del archivo; sin `hasta`, hasta el final) de un archivo de medios/. `onProgreso(0–1, texto)`; `signal` cancela.
 *  Lanza un error con un texto si no se puede.
 *  @returns {Promise<Transcripcion>} */
async function transcribirArchivo(archivo, { desde = 0, hasta = 0, idioma = 'es', forzar = false, onProgreso = /** @type {(p: number, texto?: string) => void} */ (() => {}), signal = null } = {}) {
  let r;
  try { r = await fetch('api/transcribir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archivo, desde, hasta, idioma, ...(forzar ? { forzar: true } : {}) }), signal }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'El servidor no ha podido empezar la transcripción.');
  return esperarTrabajo(j.trabajo, { onProgreso, signal });
}

/** Fase I.2: los subtítulos de los clips de una pista a tiempo de la línea de tiempo. `clips`: [{ archivo: 'medios/…', from, start, end, speed?, dur? }].
 *  El servidor usa las transcripciones guardadas de cada medio y transcribe solo lo que falta. -> { cues, recursos, nuevas, avisos, tramos, palabras } */
async function subtitularClips(clips, { idioma = 'es', onProgreso = /** @type {(p: number, texto?: string) => void} */ (() => {}), signal = null } = {}) {
  let r;
  try { r = await fetch('api/subtitular', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clips, idioma }), signal }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'El servidor no ha podido empezar los subtítulos.');
  return esperarTrabajo(j.trabajo, { onProgreso, signal });
}
/** la transcripción guardada (frases con el segundo de cada palabra); null si ya no está. Si el servidor está, la da con lo dudoso marcado
 *  (`dudoso` en frases y palabras: bucles de Whisper y texto sin voz, P.2); si no, el archivo tal cual. */
async function leerTranscripcion(archivo) {
  try { const r = await fetch('api/transcripciones/leer?archivo=' + encodeURIComponent(archivo), { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (j && Array.isArray(j.frases)) return j; } } catch (e) { /* sin servidor: el archivo */ }
  try { const r = await fetch(archivo, { cache: 'no-store' }); const j = r.ok ? await r.json() : null; return j && Array.isArray(j.frases) ? j : null; } catch (e) { return null; }
}
/* Tomas falsas detectadas (P.3) en cada transcripción guardada: se piden una vez al servidor y se guardan en memoria. archivo -> { estado, tomas, lista } */
const TOMAS = new Map();
/** { tomas: nº, lista: [{ desde, hasta, motivo, texto }] } si ya se sabe; si no, lo pide y llama a `alTerminar` cuando llegue (devuelve null mientras tanto) */
function tomasDe(archivo, alTerminar = () => {}) {
  const c = TOMAS.get(archivo);
  if (c) return c.estado === 'listo' ? c : null;
  TOMAS.set(archivo, { estado: 'pidiendo' });
  leerTranscripcion(archivo).then(j => {
    const t = j && j.tomas, lista = t && Array.isArray(t.tramos) ? t.tramos.filter(x => x.accion === 'quitar') : [];
    TOMAS.set(archivo, { estado: 'listo', tomas: t ? t.tomas | 0 : 0, lista });
    if (lista.length) alTerminar();
  }).catch(() => TOMAS.set(archivo, { estado: 'listo', tomas: 0, lista: [] }));
  return null;
}
/** olvida lo calculado de una transcripción (al volver a transcribirla o quitarla) */
const olvidarTomas = archivo => { TOMAS.delete(archivo); };

/** borra de la carpeta la transcripción guardada con esa clave */
async function borrarTranscripcion(clave) {
  try { const r = await fetch('api/transcripciones/borrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave }) }); return r.ok; } catch (e) { return false; }
}

/** el medio tiene que estar en medios/ para que el servidor lo lea: los importados antes (solo en el navegador) se suben ahora.
 *  Devuelve la ruta (y la apunta en el medio). */
async function archivoEnServidor(m) {
  if (m.file) return m.file;
  const rec = await DB.get('images', m.id).catch(() => null);
  if (!rec || !rec.blob) throw new Error('El archivo de este medio no está guardado: impórtalo otra vez.');
  const r = await subirMedio(new File([rec.blob], m.name || (m.kind === 'audio' ? 'audio.m4a' : 'video.mp4'), { type: rec.blob.type }), m.id);
  m.file = r.archivo;
  return m.file;
}

export { transcribirArchivo, subtitularClips, leerTranscripcion, borrarTranscripcion, archivoEnServidor, tomasDe, olvidarTomas };
