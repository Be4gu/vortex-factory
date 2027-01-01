/* Carpetas del canal por vídeo (Fase O.11), vistas desde la app.
   El servidor de Node (servidor.mjs) conoce la carpeta de vídeos (BEAGU_CANAL_DIR): una carpeta «AAAA-MM Tema» por vídeo con 01 Brutos … 07 Overlays, y Shorts\ para los sueltos.
   En el diálogo de exportar se elige a cuál va lo que se exporta y saveFile (services/export.js) lo guarda allí a través del servidor, en vez de descargarlo.
   Sin servidor o sin la carpeta del canal no hay selector y todo se descarga como siempre. */
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const CLAVE = 'beagu.canal.destino';

/** @typedef {{ nombre: string, mes: string, tema: string }} VideoCanal */
/** @typedef {{ raiz: string, existe: boolean, videos: VideoCanal[], activo: string | null }} EstadoCanal */
/** @type {Promise<EstadoCanal | null> | null} */
let ESTADO = null;
/** el estado del canal, o null si no hay servidor de Node (o es una versión que no lo trae). Una vez; `otraVez` vuelve a preguntar */
function estadoCanal(otraVez = false) {
  if (!LOCAL) return Promise.resolve(null);
  if (!ESTADO || otraVez) {
    ESTADO = (async () => {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 2500);
      try {
        const r = await fetch('api/canal', { signal: ctl.signal, cache: 'no-store' });
        const j = r.ok && /json/.test(r.headers.get('content-type') || '') ? await r.json() : null;
        return j && j.canal === true ? j : null;
      } catch (e) { return null; } finally { clearTimeout(to); }
    })();
  }
  return ESTADO;
}

/** @type {{ video: string, tipo: string }} video: '' (descargar como siempre), '@shorts' o el nombre de la carpeta del vídeo; tipo: short | overlay | final | miniatura… ('' = según el archivo) */
let DESTINO = { video: '', tipo: '' };
try { const j = JSON.parse(localStorage.getItem(CLAVE) || 'null'); if (j && typeof j.video === 'string') DESTINO = { video: j.video, tipo: typeof j.tipo === 'string' ? j.tipo : '' }; } catch (e) { /* sin almacenamiento */ }
const destinoCanal = () => DESTINO;
function fijarDestinoCanal(d) {
  DESTINO = { video: String(d.video || ''), tipo: String(d.tipo || '') };
  try { localStorage.setItem(CLAVE, JSON.stringify(DESTINO)); } catch (e) { /* sin almacenamiento */ }
}

/** el tipo de archivo (para la subcarpeta) según su nombre y lo que se eligió */
function tipoDeArchivo(filename, tipo = '') {
  if (tipo) return tipo;
  const ext = (/\.([a-z0-9]+)$/i.exec(filename) || [])[1]?.toLowerCase() || '';
  if (/^(srt|txt)$/.test(ext)) return 'publicacion';
  if (/^(fcpxml|drt)$/.test(ext)) return 'davinci';
  if (/^(png|jpe?g)$/.test(ext) && /miniatura/i.test(filename)) return 'miniatura';
  return /^(mp4|mov)$/.test(ext) && DESTINO.video === '@shorts' ? 'short' : 'overlay';
}
/** ¿hay que guardar en el canal? (hay destino elegido y servidor) */
const guardaEnCanal = filename => LOCAL && !!DESTINO.video && /\.(mp4|webm|mov|png|jpe?g|gif|zip|srt|txt)$/i.test(String(filename)); // el .json de copia de un proyecto no va al canal
/** guarda `data` en la carpeta elegida a través del servidor -> { ruta, archivo }. Lanza con el texto del servidor si no se puede */
async function guardarEnCanal(filename, data, tipo = '') {
  const blob = data instanceof Blob ? data : new Blob([data]);
  const q = new URLSearchParams({ destino: DESTINO.video, tipo: DESTINO.video === '@shorts' ? 'short' : tipoDeArchivo(filename, tipo || DESTINO.tipo), nombre: filename });
  const r = await fetch('api/canal/guardar?' + q, { method: 'POST', body: blob });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw new Error((j && j.error) || 'error ' + r.status);
  return j;
}

export { LOCAL, estadoCanal, destinoCanal, fijarDestinoCanal, tipoDeArchivo, guardaEnCanal, guardarEnCanal };
