import { LOCAL } from './export.js';

/* ---------- servidor local de Node (servidor.mjs): ffmpeg, medios en una carpeta y Whisper ----------
   Solo existe en la versión del ordenador, abierta con el icono. En la de claude.ai, en las pruebas y con el servidor de
   respaldo (servidor.ps1) no contesta y la app funciona igual, sin sus botones. */
/** @typedef {{ servidor: string, version: number, ffmpeg: boolean, ffmpegMotivo?: string, whisper: { listo: boolean, motivo?: string, modelo?: string, gpu?: string } }} EstadoServidor */
/** @type {Promise<EstadoServidor | null> | null} */
let ESTADO = null;
/** @type {EstadoServidor | null} lo último que se supo (para pintar sin esperar) */
let ULTIMO = null;

/** estado del servidor de Node, o null si no está. Se pregunta una vez; con `otraVez` se vuelve a preguntar */
function servidorNode(otraVez = false) {
  if (!LOCAL) return Promise.resolve(null);
  if (!ESTADO || otraVez) {
    ESTADO = (async () => {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 2500);
      try {
        const r = await fetch('api/estado', { signal: ctl.signal, cache: 'no-store' });
        const j = r.ok && /json/.test(r.headers.get('content-type') || '') ? await r.json() : null;
        return (ULTIMO = j && j.servidor === 'beagu-node' ? j : null);
      } catch (e) { return (ULTIMO = null); } finally { clearTimeout(to); }
    })();
  }
  return ESTADO;
}
const servidorUltimo = () => ULTIMO;

const dormir = ms => new Promise(r => setTimeout(r, ms));
/** espera a un trabajo del servidor y avisa del progreso (0–1); devuelve su resultado o lanza el error con su texto */
async function esperarTrabajo(id, { onProgreso = /** @type {(p: number, mensaje?: string) => void} */ (() => {}), signal = null } = {}) {
  let cancelado = false;
  const cancelar = () => { if (cancelado) return; cancelado = true; fetch(`api/trabajos/${id}/cancelar`, { method: 'POST' }).catch(() => {}); };
  if (signal) { if (signal.aborted) cancelar(); else signal.addEventListener('abort', cancelar, { once: true }); }
  let fallos = 0;
  for (;;) {
    let t;
    try { const r = await fetch(`api/trabajos/${id}`, { cache: 'no-store' }); if (!r.ok) throw new Error('trabajo'); t = await r.json(); fallos = 0; }
    catch (e) { if (++fallos > 5) throw new Error('Se ha perdido la conexión con el servidor de Beagu Studio.'); await dormir(1000); continue; }
    onProgreso(t.progreso || 0, t.mensaje || '');
    if (t.estado === 'listo') return t.resultado;
    if (t.estado === 'error') throw new Error(t.error || 'El servidor no ha podido hacerlo.');
    if (t.estado === 'cancelado') throw Object.assign(new Error('Cancelado.'), { cancelado: true });
    await dormir(t.progreso > 0 ? 700 : 400);
  }
}

/** sube un vídeo o audio a medios/ (convertir: 'video' o 'audio' lo pasa por ffmpeg a MP4 o M4A). Devuelve { archivo, dur? }.
 *  Lanza un error con un texto si no se puede. */
async function subirMedio(file, id, { convertir = 'no', onProgreso = /** @type {(p: number, mensaje?: string) => void} */ (() => {}), signal = null } = {}) {
  const q = new URLSearchParams({ id, nombre: file.name || 'medio', convertir });
  let r;
  try { r = await fetch('api/medios?' + q, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' }, signal }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 202) throw new Error(j.error || 'El servidor no ha podido guardar el archivo.');
  if (r.status === 202) return esperarTrabajo(j.trabajo, { onProgreso, signal });
  return j;
}

/** N.1: la onda del sonido de un medio de medios/, hecha por el servidor con ffmpeg (y guardada en medios/picos/).
 *  Devuelve { tieneAudio, pps?, mn?, mx?, audio? } (audio: el sonido aparte, en un M4A pequeño); lanza un error si el servidor no puede */
async function pedirPicos(archivo, { onProgreso = /** @type {(p: number, mensaje?: string) => void} */ (() => {}), signal = null } = {}) {
  let r;
  try { r = await fetch('api/picos', { method: 'POST', body: JSON.stringify({ archivo }), headers: { 'Content-Type': 'application/json' }, signal }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 202) throw new Error(j.error || 'El servidor no ha podido leer el sonido.');
  return esperarTrabajo(j.trabajo, { onProgreso, signal });
}

/** N.4: copia ligera (≤1080p) de un vídeo de medios/. Devuelve { proxy: 'medios/….proxy.mp4' | null }; null = no hacía falta */
async function pedirProxy(archivo, { onProgreso = /** @type {(p: number, mensaje?: string) => void} */ (() => {}), signal = null } = {}) {
  let r;
  try { r = await fetch('api/proxy', { method: 'POST', body: JSON.stringify({ archivo }), headers: { 'Content-Type': 'application/json' }, signal }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 202) throw new Error(j.error || 'El servidor no ha podido hacer la copia ligera.');
  return esperarTrabajo(j.trabajo, { onProgreso, signal });
}
/** @typedef {{ archivo: string, bytes: number, mtime: number }} ArchivoMedio */
/** lo que pesa app/medios y qué archivos se podrían borrar; null si no hay servidor */
async function usoMedios() {
  try { const r = await fetch('api/medios/uso', { cache: 'no-store' }); return r.ok ? /** @type {Promise<{ carpeta: string, total: number, otros: number, archivos: ArchivoMedio[] }>} */ (r.json()) : null; } catch (e) { return null; }
}
/** borra de medios/ los archivos de la lista (solo los que el servidor ofrece borrar). Devuelve { borrados, bytes, fallos } */
async function borrarMediosDe(archivos) {
  const r = await fetch('api/medios/borrar', { method: 'POST', body: JSON.stringify({ archivos }), headers: { 'Content-Type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'No se han podido borrar los archivos.');
  return /** @type {{ borrados: number, bytes: number, fallos: string[] }} */ (j);
}

/** el archivo guardado de un registro de IndexedDB: el propio blob o, si está en medios/, lo que sirve el servidor */
async function blobDeRegistro(rec, file = null) {
  if (rec && rec.blob) return rec.blob;
  const ruta = (rec && rec.remote) || file;
  if (!ruta) return null;
  try { const r = await fetch(ruta); return r.ok ? await r.blob() : null; } catch (e) { return null; }
}

export { servidorNode, servidorUltimo, esperarTrabajo, subirMedio, pedirPicos, pedirProxy, usoMedios, borrarMediosDe, blobDeRegistro };
