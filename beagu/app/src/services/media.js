import { conTransiciones } from '../model/transitions.js';
import { newCanvas, uid } from '../core/base.js';
import { IMG, LASTV, VID } from '../engine/assets.js';
import { AUD, audioCtx, ensureAudio, ensureWave, forgetSound, loadAudioFile, mixClips, refClip, refMixClip, syncClips } from './audio.js';
import { DB } from './db.js';
import { trackOff } from '../model/tracks.js';
import { ensureImages, loadImageFile } from './images.js';
import { pedirProxy, servidorNode, subirMedio } from './servidor.js';

/* ---------- medios del proyecto (Lienzo libre): fotos, vídeos y audios importados ----------
   doc.media = [{ id, kind, name, w, h, dur, file? }] y el archivo en IndexedDB (almacén images, por id), como las fotos.
   Con el servidor de Node (servidor.mjs) los vídeos y audios van en cambio a la carpeta medios/ (file) y en IndexedDB queda solo
   { id, remote }: así no se pierden si se borran los datos del navegador, y el servidor puede convertirlos o transcribirlos.
   Aquí quedan los archivos como URL de blob, la vista previa de cada uno, los <video> de las capas (que se ven
   y suenan al instante del cabezal) y la mezcla del sonido para el MP4. */
/** @typedef {import('../model/types').MediaItem} MediaItem */
const URLS = new Map(); // id del medio -> URL de blob (vídeos)
/** @type {Map<string, HTMLCanvasElement>} */
const POSTER = new Map(); // id del medio -> vista previa pequeña (panel «Medios»)
/** medios cuyo archivo ya no está (se comprueba al abrir el proyecto). Lo leen la tarjeta, el clip y el inspector (K.7) */
const MISSING = new Set();
/* avisos para el editor: onFrame = hay un fotograma nuevo que pintar; onChange = ha llegado una vista previa */
const MEDIA_EVENTS = { onFrame: () => {}, onChange: () => {}, onProxy: (/** @type {string} */ _id) => {}, onCopias: (/** @type {number} */ _faltan, /** @type {number} */ _hechas) => {} };
/* N.4: copia ligera (960 px y 30 fps como mucho) de los vídeos grandes: el editor reproduce esta y la exportación usa el original. id del medio -> dirección */
/** @type {Map<string, string>} */
const PROXIES = new Map();
let ORIGINALES = false; // true mientras se exporta
const rutaProxy = file => String(file || '').replace(/[.][^./]+$/, '') + '.proxy.mp4';
const esGrande = m => Math.max(m.w || 0, m.h || 0) > 1920;

const EXT = { video: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv'], audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'weba'], image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'] };
/** @returns {'image' | 'video' | 'audio' | null} */
function kindOf(file) {
  const t = (file.type || '').split('/')[0];
  if (t === 'image' || t === 'video' || t === 'audio') return t;
  const ext = (file.name || '').split('.').pop().toLowerCase();
  return /** @type {any} */ (Object.keys(EXT).find(k => EXT[k].includes(ext)) || null);
}
const once = (v, ev) => new Promise(r => v.addEventListener(ev, r, { once: true }));
const round2 = v => Math.round(v * 100) / 100;

/* abre el vídeo: tamaño, duración y una vista previa (lanza un error con un texto para el usuario si no se puede) */
async function probeVideo(url) {
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true;
  const fail = once(v, 'error').then(() => { throw new Error('formato'); });
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('formato')), 20000));
  v.src = url;
  try {
    await Promise.race([once(v, 'loadeddata'), fail, timeout]);
    if (!v.videoWidth) throw new Error('formato');
    // los WebM grabados en el navegador no traen la duración: se averigua yendo al final
    if (!Number.isFinite(v.duration)) { v.currentTime = 1e9; await Promise.race([once(v, 'seeked'), timeout]); }
    const dur = v.duration, w = v.videoWidth, h = v.videoHeight;
    v.currentTime = Math.min(1, dur * .1); await Promise.race([once(v, 'seeked'), timeout]);
    const pw = 192, poster = newCanvas(pw, Math.round(pw * h / w)); poster.getContext('2d').drawImage(v, 0, 0, poster.width, poster.height);
    return { w, h, dur: round2(dur), poster };
  } catch (e) {
    throw new Error('No se ha podido abrir ese vídeo en el navegador. Los MP4 (H.264) y WebM van bien; los .mov del iPhone (HEVC) no suelen abrirse: conviértelo a MP4.');
  } finally { v.removeAttribute('src'); v.load(); }
}

/* con el servidor de Node: el archivo va a la carpeta medios/ (si no se puede, se queda en el navegador como siempre) */
const SIN_FFMPEG = 'Para convertirlo falta el motor de vídeo (ffmpeg). Prepáralo en Pizarra › Ajustes › Programas que usa, o instálalo con «winget install Gyan.FFmpeg».';
const pctTxt = p => Math.round(p * 100) + ' %';

/* desde ahora el editor reproduce la copia ligera de ese medio. Si se está exportando no se toca nada: al acabar, el editor ya la coge */
function usarCopia(id, proxy) {
  PROXIES.set(id, proxy); if (ORIGINALES) return;
  for (const [lid, v] of [...VID]) if (v.dataset.src === id) dropVideo(lid); // se vuelven a crear con la copia ligera
  for (const v of POOL.get(id) || []) destruir(v);
  POOL.delete(id); MEDIA_EVENTS.onFrame();
}
/* N.4: la copia ligera se hace después de importar, sin parar al editor; al terminar, los vídeos de las capas pasan a usarla */
function crearProxyAtras(id, archivo, name, aviso) {
  aviso(`Haciendo una copia ligera de «${name}» para que se vea fluido (el original no se toca)…`, 0);
  pedirProxy(archivo).then(r => {
    if (!r || !r.proxy) return;
    usarCopia(id, r.proxy); MEDIA_EVENTS.onProxy(id);
  }).catch(() => { /* sin copia ligera se sigue con el original */ });
}
/* los vídeos grandes que no se importan a mano (los de los shorts que monta Claude, los de proyectos de antes): al abrir el proyecto se les hace la copia
   ligera que falte, de una en una para no ahogar el ordenador. Cada archivo se pide una sola vez por sesión: si falla, se sigue con el original */
const PEDIDAS = new Set(), COLA_COPIAS = /** @type {{ id: string, archivo: string }[]} */ ([]);
let copiando = false;
async function copiasQueFaltan(faltan) {
  const nuevas = faltan.filter(m => !PEDIDAS.has(m.archivo)); if (!nuevas.length) return;
  const srv = await servidorNode(); if (!srv || !srv.ffmpeg) return;
  for (const m of nuevas) if (!PEDIDAS.has(m.archivo)) { PEDIDAS.add(m.archivo); COLA_COPIAS.push(m); }
  if (copiando || !COLA_COPIAS.length) return;
  copiando = true; let hechas = 0; MEDIA_EVENTS.onCopias(COLA_COPIAS.length, 0);
  try {
    for (let m; (m = COLA_COPIAS.shift());) { try { const r = await pedirProxy(m.archivo); if (r && r.proxy) { usarCopia(m.id, r.proxy); hechas++; } } catch (e) { /* con el original */ } }
  } finally { copiando = false; MEDIA_EVENTS.onCopias(0, hechas); }
}
/** importa un archivo al proyecto: lo guarda y devuelve el medio para doc.media (lanza un error con un texto si no se puede).
 *  Con el servidor de Node, lo guarda en medios/ y convierte con ffmpeg lo que el navegador no abre (los .mov HEVC del iPhone).
 *  `aviso(texto)` cuenta lo que tarda (conversión). `idFijo`: el medio conserva ese id (al volver a buscar el archivo de un medio perdido, K.7).
 *  @returns {Promise<MediaItem>} */
async function importMedia(file, aviso = /** @type {(texto: string, p?: number) => void} */ (() => {}), idFijo = /** @type {string | null} */ (null), { signal = /** @type {AbortSignal | null} */ (null) } = {}) {
  const kind = kindOf(file), name = (file.name || 'Archivo').slice(0, 120);
  if (!kind) throw new Error(`«${name}» no es una foto, un vídeo ni un audio.`);
  if (kind === 'image') {
    let id; try { id = await loadImageFile(file, idFijo || undefined); } catch (e) { throw new Error(`No se ha podido abrir la foto «${name}».`); }
    const r = IMG.get(id); POSTER.set(id, r.canvas); return { id, kind, name, w: r.w, h: r.h };
  }
  const srv = await servidorNode(), id = idFijo || uid();
  const convertir = tipo => subirMedio(file, id, { convertir: tipo, signal, onProgreso: p => aviso(`Convirtiendo «${name}» para el navegador… ${pctTxt(p)}`, p) });
  if (kind === 'audio') {
    let archivo = null;
    try { await loadAudioFile(file, { guardar: !srv, id }); }
    catch (e) {
      if (!srv) throw new Error(`No se ha podido leer el audio «${name}». Prueba con un MP3, WAV o M4A.`);
      if (!srv.ffmpeg) throw new Error(`El navegador no puede leer el audio «${name}». ${SIN_FFMPEG}`);
      archivo = (await convertir('audio')).archivo; // el servidor lo pasa a M4A
      const blob = await (await fetch(archivo)).blob();
      try { await loadAudioFile(blob, { guardar: false, id }); } catch (e2) { throw new Error(`No se ha podido leer el audio «${name}».`); }
    }
    if (srv && !archivo) { try { archivo = (await subirMedio(file, id, { signal })).archivo; } catch (e) { if (signal && signal.aborted) throw Object.assign(new Error('Cancelado.'), { cancelado: true }); archivo = null; } }
    if (archivo) await DB.put('images', { id, remote: archivo, audio: true });
    else if (srv) await DB.put('images', { id, blob: file, audio: true }); // el servidor no lo ha guardado: se queda en el navegador
    return { id, kind, name, dur: round2(AUD.get(id).buffer.duration), ...(archivo ? { file: archivo } : {}) };
  }
  let url = URL.createObjectURL(file), archivo = null;
  try {
    let m;
    try { m = await probeVideo(url); }
    catch (e) {
      if (!srv) throw e;
      if (!srv.ffmpeg) throw new Error(`El navegador no puede abrir «${name}». ${SIN_FFMPEG}`);
      URL.revokeObjectURL(url); url = null;
      aviso(`Convirtiendo «${name}» para el navegador…`);
      archivo = (await convertir('video')).archivo; // MP4 H.264 hecho por el servidor
      url = archivo;
      try { m = await probeVideo(url); } catch (e2) { throw new Error(`«${name}» se ha convertido pero el navegador sigue sin abrirlo.`); }
    }
    if (srv && !archivo) { aviso(`Guardando «${name}» en la carpeta de medios…`); try { archivo = (await subirMedio(file, id, { signal })).archivo; } catch (e) { if (signal && signal.aborted) throw Object.assign(new Error('Cancelado.'), { cancelado: true }); archivo = null; } }
    await DB.put('images', archivo ? { id, remote: archivo, video: true } : { id, blob: file, video: true });
    URLS.set(id, url); POSTER.set(id, m.poster);
    if (srv && srv.ffmpeg && archivo && esGrande(m)) crearProxyAtras(id, archivo, name, aviso); // N.4: copia ligera en segundo plano
    return { id, kind, name, w: m.w, h: m.h, dur: m.dur, ...(archivo ? { file: archivo } : {}) };
  } catch (e) { if (url && url.startsWith('blob:')) URL.revokeObjectURL(url); throw e; }
}

/* carga lo que necesita el documento: las fotos y vídeos del panel y los archivos de las capas de vídeo y audio */
async function ensureMedia(doc) {
  const items = doc.media || [];
  await ensureImages(items.filter(m => m.kind === 'image').map(m => m.id));
  for (const m of items) if (m.kind === 'image' && IMG.has(m.id) && !POSTER.has(m.id)) POSTER.set(m.id, IMG.get(m.id).canvas);
  // un mismo medio puede ser el vídeo de una capa y el sonido de otra (un vídeo con su audio vinculado)
  const wantVideo = new Set(), wantAudio = new Set();
  for (const m of items) if (m.kind === 'video') wantVideo.add(m.id); else if (m.kind === 'audio') wantAudio.add(m.id);
  for (const L of doc.layers) if (L.type === 'video') wantVideo.add(L.src); else if (L.type === 'audio') wantAudio.add(L.src);
  const files = new Map(items.filter(m => m.file).map(m => [m.id, m.file])); // medios guardados en la carpeta medios/ del servidor
  for (const id of wantAudio) { if (wantVideo.has(id)) await ensureWave(id, files.get(id)); else await ensureAudio(id, files.get(id)); } // el sonido de un vídeo se decodifica aparte
  const sinCopia = [];
  for (const id of wantVideo) {
    if (!URLS.has(id)) {
      const rec = await DB.get('images', id).catch(() => null);
      // en el navegador (blob) o en medios/ (el vídeo se ve y salta desde la dirección del servidor)
      if (rec && rec.blob) URLS.set(id, URL.createObjectURL(rec.blob)); else if (rec && rec.remote) URLS.set(id, rec.remote); else if (files.has(id)) URLS.set(id, files.get(id));
    }
    // N.4: ¿hay copia ligera? (la hace el servidor junto al vídeo grande: medios/<nombre>.proxy.mp4)
    const mi = items.find(m => m.id === id);
    if (mi && mi.file && esGrande(mi) && !PROXIES.has(id)) {
      const px = rutaProxy(mi.file);
      try { const r = await fetch(px, { method: 'HEAD' }); if (r.ok && /video/.test(r.headers.get('content-type') || '')) PROXIES.set(id, px); else if (r.status === 404) sinCopia.push({ id, archivo: mi.file }); } catch (e) { /* sin servidor: se ve el original */ }
    }
    // la vista previa, sin esperar
    if (URLS.has(id) && !POSTER.has(id)) probeVideo(PROXIES.get(id) || URLS.get(id)).then(m => { POSTER.set(id, m.poster); MEDIA_EVENTS.onChange(); }).catch(() => {});
  }
  copiasQueFaltan(sinCopia).catch(() => {}); // sin esperar: el proyecto se abre ya
}
const mediaLoaded = id => URLS.has(id) || AUD.has(id) || IMG.has(id);

/* ---------- medio cuyo archivo falta (K.7) ----------
   Un vídeo o audio guardado en medios/ puede haberse movido o borrado; uno guardado en el navegador, perderse con los datos del sitio.
   Al abrir el proyecto se comprueba cada medio, y los que faltan se marcan en el panel, en la línea de tiempo y en el inspector. */
const mediaMissing = id => MISSING.has(id);
/* ¿está el archivo del medio? Foto: se ha podido cargar. Vídeo y audio: el registro del navegador o, si están en medios/, que el servidor lo tenga (HEAD).
   Si no se puede preguntar (sin red), no se da por perdido */
async function mediaPresent(m) {
  if (m.kind === 'image') return IMG.has(m.id);
  const rec = await DB.get('images', m.id).catch(() => null);
  if (rec && rec.blob) return true;
  const ruta = (rec && rec.remote) || m.file;
  if (!ruta) return false;
  try {
    const r = await fetch(ruta, { method: 'HEAD', cache: 'no-store' });
    return r.ok && !/text\/html/i.test(r.headers.get('content-type') || ''); // un servidor que responde con la página de inicio a una ruta que no existe tampoco la tiene
  } catch (e) { return true; }
}
/** Comprueba los medios del documento (los de doc.media y los vídeos y audios de las capas) y actualiza cuáles faltan; devuelve si algo ha cambiado.
 *  Se llama con los medios ya cargados (ensureMedia): una foto que no se ha podido cargar se da por perdida. */
async function checkMedia(doc) {
  const items = [...(doc.media || [])], known = new Set(items.map(m => m.id));
  for (const L of doc.layers) if ((L.type === 'video' || L.type === 'audio') && L.src && !known.has(L.src)) { known.add(L.src); items.push({ id: L.src, kind: L.type, name: L.name || L.src }); }
  const hechos = await Promise.all(items.map(async m => /** @type {[string, boolean]} */ ([m.id, await mediaPresent(m)])));
  let changed = false;
  for (const [id, ok] of hechos) if (ok === MISSING.has(id)) { changed = true; if (ok) MISSING.delete(id); else MISSING.add(id); }
  return changed;
}
/* el medio va a sustituirse por otro archivo con el mismo id: se olvida lo que se tenía de él (URL, vista previa, sonido y los vídeos de las capas) */
function forgetMedia(doc, id) {
  for (const L of doc.layers) if (L.type === 'video' && L.src === id) dropVideo(L.id);
  for (const v of POOL.get(id) || []) destruir(v);
  POOL.delete(id); LASTV.delete(id);
  const u = URLS.get(id); if (u && u.startsWith('blob:')) URL.revokeObjectURL(u);
  URLS.delete(id); PROXIES.delete(id); POSTER.delete(id); forgetSound(id);
}
const markFound = id => { MISSING.delete(id); };
/* capas que usan el medio */
const mediaUses = (doc, id) => doc.layers.filter(L => (L.type === 'video' || L.type === 'audio' || L.type === 'image') && L.src === id).length;

/* ---------- vídeos de las capas ---------- */
/* segundo del archivo que corresponde al instante t de la animación */
function fileTime(L, t, v = null) {
  const s = (L.from || 0) + (t - L.start), end = v && Number.isFinite(v.duration) ? v.duration - .001 : Infinity;
  return Math.max(0, Math.min(end, s));
}
/** @type {WeakMap<HTMLVideoElement, GainNode>} */
const GAINS = new WeakMap();
/** @type {WeakMap<HTMLVideoElement, number>} instante pedido mientras el vídeo aún estaba saltando */
const WANT = new WeakMap();
/* P.0: dos cortes seguidos del mismo archivo no cargan un <video> nuevo cada vez: al acabar un tramo su elemento pasa a un
   pequeño fondo y el siguiente corte lo reutiliza (o usa el otro, ya colocado en su inicio: «ping-pong») */
/** @type {Map<string, HTMLVideoElement[]>} */
const POOL = new Map();
/* <video> abiertos a la vez entre todos los archivos (los que se ven, los que esperan colocados y los libres). Cada uno mantiene abierta una conexión
   con el servidor aunque esté parado, y el navegador solo abre 6 con el mismo sitio: con más, los que hacen falta se quedan esperando sus datos y la
   imagen se congela en cada corte. Con 5 queda una libre para todo lo demás (la bandeja, la biblioteca, guardar) */
const MAX_VIVOS = 5;
const PRE = 1; // segundos de antelación con que se prepara un corte con el editor parado
/* reproduciendo, los cortes se preparan con más margen y por orden de prisa, hasta donde llega MAX_VIVOS: de cada archivo, los dos siguientes (aunque falten
   hasta LEJOS segundos) y, hasta COLA_MAX, los que empiezan en menos de PRE_MARCHA. Un salto en un vídeo con pocos fotogramas clave (una grabación de
   pantalla: uno cada 4 s) tarda más de medio segundo. LEJOS queda por debajo de los 15 s en que el navegador duerme un <video> parado (despertarlo es otro salto) */
const PRE_MARCHA = 3, LEJOS = 10, COLA_MAX = 4;
/* reproduciendo, cada vídeo sigue al cabezal: dentro de TOL está en su sitio; hasta ALCANZABLE por detrás (o por delante) se corrige con la velocidad, sin saltar;
   aparcado menos de CERCA por delante arranca ya (se frena solo) y con más espera a que llegue el cabezal */
const TOL = .04, CERCA = .12, ALCANZABLE = .5, ESPERA_MAX = 1.5;
/* lo que tarda un salto en cada archivo (s), aprendido de los que ya se han hecho (media móvil) */
/** @type {Map<string, number>} */
const LAT = new Map();
/** @type {WeakMap<HTMLVideoElement, number>} cuándo se pidió el salto en curso */
const T_SALTO = new WeakMap();
const latencia = src => Math.min(1.2, Math.max(.08, (LAT.get(src) ?? .25) + .05));
function anotarSalto(v) {
  const t0 = T_SALTO.get(v); if (t0 == null) return;
  T_SALTO.delete(v);
  const d = Math.min(2, (performance.now() - t0) / 1000), src = v.dataset.src, a = LAT.get(src);
  LAT.set(src, a == null ? d : a * .7 + d * .3);
}
function nuevoVideo(src, url) {
  const v = document.createElement('video'); v.dataset.src = src; v.preload = 'auto'; v.playsInline = true;
  // al terminar de saltar: si mientras tanto se pidió otro instante, se va a él; si no, hay fotograma nuevo
  v.addEventListener('seeked', () => {
    anotarSalto(v);
    const w = WANT.get(v); WANT.delete(v);
    if (w != null && Math.abs(v.currentTime - w) > .001) { T_SALTO.set(v, performance.now()); v.currentTime = w; } else MEDIA_EVENTS.onFrame();
  });
  v.addEventListener('loadeddata', () => MEDIA_EVENTS.onFrame());
  v.src = url;
  return v;
}
function destruir(v) { v.pause(); WANT.delete(v); T_SALTO.delete(v); v.removeAttribute('src'); v.load(); }
/** cuántos <video> hay abiertos ahora mismo (los de las capas y los libres) */
function videosAbiertos() { let n = VID.size; for (const p of POOL.values()) n += p.length; return n; }
/* cierra elementos libres hasta que no haya más de `tope` abiertos, empezando por los del archivo que lleva más tiempo sin usarse */
function hacerSitio(tope) {
  let n = videosAbiertos();
  for (const [src, p] of POOL) { while (p.length && n > tope) { destruir(p.shift()); n--; } if (!p.length) POOL.delete(src); if (n <= tope) break; }
}
function videoEl(L) {
  let v = VID.get(L.id);
  if (v && v.dataset.src === L.src) return v;
  if (v) dropVideo(L.id);
  const url = (!ORIGINALES && PROXIES.get(L.src)) || URLS.get(L.src); if (!url) return null;
  v = (POOL.get(L.src) || []).pop();
  if (!v) { hacerSitio(MAX_VIVOS - 1); v = nuevoVideo(L.src, url); } // uno nuevo: antes se cierra algún libre de otro archivo si ya no cabe
  VID.set(L.id, v);
  return v;
}
/* N.4: al exportar se usan los archivos originales (con su resolución completa); al terminar, otra vez las copias ligeras */
function usarOriginales(on) {
  if (ORIGINALES === on) return; ORIGINALES = on;
  if (!PROXIES.size) return;
  for (const id of [...VID.keys()]) dropVideo(id);
  for (const pool of POOL.values()) for (const v of pool) destruir(v);
  POOL.clear();
}
const originalesEnUso = () => ORIGINALES;
function dropVideo(id) { const v = VID.get(id); if (!v) return; destruir(v); VID.delete(id); }
/* guarda el fotograma que enseña ahora el elemento: es lo que se pinta de ese archivo mientras un <video> suyo aún no tiene imagen (está saltando) */
function guardarUltimo(v) {
  if (!(v.readyState >= 2 && v.videoWidth)) return;
  const src = v.dataset.src;
  let c = LASTV.get(src);
  if (!c) LASTV.set(src, c = newCanvas(v.videoWidth, v.videoHeight));
  if (c.width !== v.videoWidth || c.height !== v.videoHeight) { c.width = v.videoWidth; c.height = v.videoHeight; }
  c.getContext('2d').drawImage(v, 0, 0);
}
/* el tramo ha acabado: guarda su último fotograma (para que el corte no se vea negro si el siguiente tarda) y deja el elemento libre */
function soltarVideo(id) {
  const v = VID.get(id); if (!v) return;
  VID.delete(id);
  const src = v.dataset.src;
  guardarUltimo(v);
  v.pause(); WANT.delete(v); if (v.playbackRate !== 1) v.playbackRate = 1;
  const pool = POOL.get(src) || [];
  POOL.delete(src); POOL.set(src, pool); // el archivo recién usado pasa al final: los primeros del mapa son los que llevan más tiempo sin usarse
  if (URLS.has(src) && !pool.includes(v)) pool.push(v); else destruir(v);
  hacerSitio(MAX_VIVOS);
}
/* el sonido del vídeo pasa por un control de volumen (así puede subir de 100 %) */
function gainOf(v) {
  let g = GAINS.get(v);
  if (!g) { try { const c = audioCtx(); g = c.createGain(); c.createMediaElementSource(v).connect(g).connect(c.destination); GAINS.set(v, g); } catch (e) { return null; } }
  if (g.context.state === 'suspended') /** @type {AudioContext} */ (g.context).resume();
  return g;
}
/* `visible`: el elemento es el que se está pintando; antes de saltar se guarda su fotograma, que es lo que se ve hasta que llega el nuevo */
function seekTo(v, s, visible = false) {
  if (Math.abs(v.currentTime - s) < .004) return;
  if (v.seeking) { WANT.set(v, s); return; }
  if (visible) guardarUltimo(v);
  T_SALTO.set(v, performance.now()); v.currentTime = s;
}
/* el vídeo ha quedado lejos del cabezal mientras se reproduce (un salto, la vuelta del bucle, un corte que no llegó a tiempo): salta un poco POR DELANTE
   —lo que suele tardar un salto en ese archivo— y espera ahí al cabezal. Saltar justo a donde está el cabezal no sirve: al acabar el salto el cabezal
   ya ha pasado, hace falta otro, y un salto detrás de otro deja la imagen congelada */
function saltarPorDelante(v, L, ft) {
  if (!v.paused) v.pause();
  const fin = Number.isFinite(v.duration) ? v.duration - .05 : Infinity, tope = (L.from || 0) + (L.end - L.start) - .02; // sin pasarse del final del tramo
  seekTo(v, Math.max(0, Math.min(ft + latencia(L.src), tope, fin)), true);
}
/* velocidad con que un vídeo en marcha recupera su sitio: d = lo que va por delante del cabezal (s; negativo = por detrás) */
function ritmo(v, d, rate) {
  const corrigiendo = Math.abs(v.playbackRate - rate) > .004;
  if (Math.abs(d) < (corrigiendo ? .012 : TOL)) return rate;
  return Math.round(rate * Math.min(2.5, Math.max(.4, 1 - d * 4)) * 100) / 100; // 0,1 s de retraso → 1,4×: se recupera en unas décimas
}
/* su sonido sale por el propio <video> (los proyectos de antes): no se le toca la velocidad y es él quien marca el tiempo (videoClock) */
const suenaSolo = L => !L.silent && !L.muted && (L.vol ?? 1) > 0;
/* en cada fotograma del editor: cada vídeo, reproduciéndose a la vez que el cabezal o quieto en su fotograma.
   `vuelta` (reproduciendo en bucle): { a: instante al que volverá el cabezal, falta: segundos que quedan para que vuelva } */
function syncVideos(doc, t, playing, rate, vuelta = null) {
  doc = conTransiciones(doc); // en una transición se ven dos clips a la vez
  const marcha = playing && rate > 0;
  // solo existe el elemento de lo que se ve ahora y de lo que viene: parado, lo que empieza en menos de PRE segundos; reproduciendo, los cortes que se preparan
  const dentro = L => t + 1e-6 < L.end && (marcha ? t + 1e-6 >= L.start : t >= L.start - PRE);
  /** @type {Map<string, number>} capa que aún no se ve -> instante de la animación en el que espera colocado su elemento */
  const pronto = new Map();
  if (marcha) {
    // lo que se verá al volver al principio del bucle y, de cada archivo, los cortes que vienen; se reparten los elementos que quedan, primero lo que más prisa corre
    const cola = new Map(), cand = []; let hueco = MAX_VIVOS;
    for (const L of doc.layers) {
      if (L.type !== 'video') continue;
      if (dentro(L)) { hueco--; continue; }
      if (L.hidden || trackOff(doc, L)) continue;
      if (vuelta && vuelta.falta < PRE_MARCHA && vuelta.a + 1e-6 >= L.start && vuelta.a + 1e-6 < L.end) { cand.push({ L, i: -1, en: vuelta.a }); continue; }
      if (!(L.start > t) || L.start - t > LEJOS) continue;
      const q = cola.get(L.src); if (q) q.push(L); else cola.set(L.src, [L]);
    }
    for (const q of cola.values()) { q.sort((a, b) => a.start - b.start); for (let i = 0; i < q.length && i < COLA_MAX; i++) if (i < 2 || q[i].start - t < PRE_MARCHA) cand.push({ L: q[i], i, en: q[i].start }); }
    // primero el corte siguiente de cada archivo; después el segundo, y entre iguales, el del archivo que más tarda en saltar
    cand.sort((a, b) => a.i - b.i || latencia(b.L.src) - latencia(a.L.src) || a.L.start - b.L.start);
    for (const c of cand) { if (pronto.size >= Math.max(1, hueco)) break; pronto.set(c.L.id, c.en); }
  }
  // primero se sueltan los que ya no hacen falta: así el corte que se prepara ahora reutiliza su elemento en vez de abrir uno más
  for (const id of [...VID.keys()]) { const L = doc.layers.find(l => l.id === id); if (!L || L.type !== 'video' || !(dentro(L) || pronto.has(id))) soltarVideo(id); }
  for (const L of doc.layers) {
    if (L.type !== 'video') continue;
    const vivo = dentro(L), espera = vivo ? null : pronto.get(L.id);
    if (!vivo && espera == null) continue;
    const v = videoEl(L); if (!v || v.readyState < 1) continue;
    const on = vivo && !L.hidden && !trackOff(doc, L) && t + 1e-6 >= L.start, ft = fileTime(L, t, v);
    if (on && marcha) {
      // un vídeo con `silent` (su sonido va en una capa de audio vinculada) se ve pero no suena: volumen 0 (o mudo si no hay control de volumen)
      const cola = L.colaDe !== undefined && t >= L.colaDe - 1e-6; // sigue debajo del que entra, pero su sonido acaba en el corte
      const g = gainOf(v), mute = (!!L.silent || cola) && !g; if (g) g.gain.value = L.muted || L.silent || cola ? 0 : (L.vol ?? 1);
      if (cola && !g) v.muted = true;
      const solo = suenaSolo(L), d = v.currentTime - ft; // d > 0: el vídeo va (o espera) por delante del cabezal
      if (v.paused) {
        if (v.seeking || v.readyState < 2 || WANT.has(v) || v.ended) continue; // llegando a su sitio (o el archivo se ha acabado: se queda en su último fotograma)
        // no arranca hasta estar en su instante (si no, se vería y sonaría un trozo de otro sitio): si está lejos, salta por delante del cabezal y lo espera
        if (d > ESPERA_MAX || d < -(solo ? TOL : ALCANZABLE)) { saltarPorDelante(v, L, ft); continue; }
        if (d > (solo ? TOL : CERCA)) continue; // aparcado por delante: arranca cuando llegue el cabezal
        const r = solo ? rate : ritmo(v, d, rate); if (v.playbackRate !== r) v.playbackRate = r;
        // si el navegador no deja que suene sin un clic antes, se reproduce sin sonido
        v.muted = mute; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
      } else if (solo) {
        if (v.playbackRate !== rate) v.playbackRate = rate;
        if (Math.abs(d) > .15) saltarPorDelante(v, L, ft); // se ha ido (un salto, el bucle)
      } else if (Math.abs(d) > ALCANZABLE) saltarPorDelante(v, L, ft);
      else { const r = ritmo(v, d, rate); if (Math.abs(v.playbackRate - r) > .004) v.playbackRate = r; } // un desfase pequeño se recupera acelerando o frenando un poco, sin cortar la imagen
    } else {
      if (!v.paused) v.pause();
      // aún no ha empezado: espera ya colocado en su primer fotograma (así arranca a tiempo)
      seekTo(v, on ? ft : fileTime(L, espera ?? L.start, v), on);
    }
  }
}
/* instante de la animación según el vídeo que se está reproduciendo con su propio sonido (null si no hay ninguno): mientras suena,
   el cabezal lo sigue a él, así imagen, sonido y rótulos no se separan. Un vídeo sin sonido propio (`silent`: va en una capa de audio aparte)
   no marca el tiempo: es él quien sigue al cabezal (syncVideos), y un tropiezo suyo no arrastra ni al cabezal ni al sonido */
function videoClock(doc, t) {
  for (const L of doc.layers) {
    if (L.type !== 'video' || L.hidden || !suenaSolo(L) || trackOff(doc, L) || !(t + 1e-6 >= L.start && t + 1e-6 < L.end)) continue;
    const v = VID.get(L.id); if (v && !v.paused && !v.seeking && !v.ended && v.readyState >= 3) return L.start + v.currentTime - (L.from || 0);
  }
  return null;
}
function stopVideos() { for (const v of VID.values()) if (!v.paused) v.pause(); }
/* exportación: cada vídeo visible en t, parado exactamente en su fotograma. Se espera a que esté quieto, en ese
   instante y con la imagen (un aviso de «salto terminado» puede ser de un salto anterior); como mucho, 6 s */
async function prepareVideos(doc, t) {
  doc = conTransiciones(doc);
  usarOriginales(true);
  // los trozos que ya han pasado (o aún no tocan) se sueltan: aquí no pasa syncVideos, y sin esto queda un <video> abierto por cada corte. En un vídeo de
  // 6 minutos eran más de cien: se llenaba la tarjeta gráfica y la exportación moría («Cannot call 'encode' on a closed codec»)
  for (const id of [...VID.keys()]) { const L = doc.layers.find(l => l.id === id); if (!L || t < L.start || t > L.end) soltarVideo(id); }
  await Promise.all(doc.layers.filter(L => L.type === 'video' && !L.hidden && !trackOff(doc, L) && t >= L.start && t <= L.end).map(async L => {
    const v = videoEl(L); if (!v) return;
    if (!v.paused) v.pause();
    WANT.delete(v);
    const until = performance.now() + 6000;
    while (performance.now() < until) {
      const s = fileTime(L, t, v), here = Math.abs(v.currentTime - s) < 1e-3;
      if (here && !v.seeking && v.readyState >= 2) return;
      if (!here && !v.seeking && v.readyState >= 1) v.currentTime = s;
      // se espera al aviso que toca (sin dejar escuchas sueltas en cada fotograma de una exportación larga)
      const ev = v.readyState < 1 ? 'loadedmetadata' : v.seeking ? 'seeked' : 'canplay';
      await new Promise(r => { const done = () => { clearTimeout(to); v.removeEventListener(ev, done); r(); }, to = setTimeout(done, 50); v.addEventListener(ev, done); });
    }
  }));
}
/* ¿el vídeo de la capa está cargado y quieto en un fotograma? (sin crear el elemento si no existe) */
const videoListo = L => { const v = VID.get(L.id); return !!v && v.readyState >= 2 && !v.seeking; };
/* miniatura de la galería: coloca los vídeos que se ven en `t` (con la copia ligera, sin tocar la exportación) y devuelve
   con qué soltarlos después. Si el vídeo no llega en `espera` ms se pinta lo que haya (como antes). */
async function videosParaMiniatura(doc, t, espera = 4000) {
  doc = conTransiciones(doc);
  const capas = doc.layers.filter(L => L.type === 'video' && !L.hidden && !trackOff(doc, L) && t >= L.start && t <= L.end);
  const usados = [];
  await Promise.all(capas.map(async L => {
    const nuevo = !VID.has(L.id);
    const v = videoEl(L); if (!v) return;
    if (nuevo) usados.push(L.id);
    if (!v.paused) return; // el editor lo está reproduciendo: se pinta tal cual
    WANT.delete(v);
    const until = performance.now() + espera;
    while (performance.now() < until) {
      const s = fileTime(L, t, v), here = Math.abs(v.currentTime - s) < 1e-3;
      if (here && !v.seeking && v.readyState >= 2) return;
      if (!here && !v.seeking && v.readyState >= 1) v.currentTime = s;
      const ev = v.readyState < 1 ? 'loadedmetadata' : v.seeking ? 'seeked' : 'canplay';
      await new Promise(r => { const done = () => { clearTimeout(to); v.removeEventListener(ev, done); r(); }, to = setTimeout(done, 50); v.addEventListener(ev, done); });
    }
  }));
  return () => { for (const id of usados) soltarVideo(id); };
}

/* ---------- sonido: el audio de referencia y las capas de audio (los vídeos suenan por su cuenta) ---------- */
function syncSound(doc, t, playing, rate) {
  const clips = doc.audio ? [refClip(doc.audio, t)] : [];
  for (const L of doc.layers) if (L.type === 'audio' && !L.hidden && !L.muted && !trackOff(doc, L) && t >= L.start - 1 && t < L.end)
    clips.push({ key: L.id, id: L.src, from: L.from || 0, at: (L.from || 0) + (t - L.start), end: (L.from || 0) + (L.end - L.start), vol: L.vol ?? 1 });
  return syncClips(clips, playing, rate); // lo que el sonido va por delante del cabezal (o null)
}
/* lo que suena: las capas de audio y los vídeos que suenan por su cuenta (sin `silent`: los proyectos de antes) */
const sounds = L => (L.type === 'audio' || (L.type === 'video' && !L.silent)) && !L.hidden && !L.muted && (L.vol ?? 1) > 0;
function hasSound(doc) { return !!(doc.audio && doc.audio.inExport !== false && AUD.has(doc.audio.id)) || doc.layers.some(L => sounds(L) && !trackOff(doc, L)); }
/* un clip de mezcla visto desde el segundo `from` de la animación (exportar solo un tramo): lo que ya había empezado entra recortado; null si ya ha terminado */
function shiftClip(cl, from) {
  if (!from) return cl;
  const lead = from - cl.when, length = cl.length - Math.max(0, lead);
  return length > 0 ? { ...cl, when: Math.max(0, -lead), offset: cl.offset + Math.max(0, lead), length } : null;
}
/* todo el sonido de la animación mezclado, para el MP4 (el de un vídeo sin pista de audio simplemente no suena).
   from: segundo de la animación donde empieza el vídeo (con «solo el tramo I/O»); dur: lo que dura la mezcla */
async function mixDoc(doc, dur, from = 0) {
  // `explicito`: el audio que alguien puso a propósito (el de referencia o una capa de audio); el de un vídeo puede no existir y no es un fallo
  const clips = doc.audio && doc.audio.inExport !== false ? [{ ...refMixClip(doc.audio, from), explicito: true }] : [];
  for (const L of doc.layers) if (sounds(L) && !trackOff(doc, L)) { const cl = shiftClip({ id: L.src, when: L.start, offset: L.from || 0, length: L.end - L.start, vol: L.vol ?? 1 }, from); if (cl) clips.push({ ...cl, explicito: L.type === 'audio' }); }
  for (const cl of clips) await ensureAudio(cl.id);
  const mezcla = await mixClips(clips, dur);
  // un audio puesto a propósito que no se ha podido leer (falta el archivo, el navegador no lo decodifica) no debe perderse en silencio (K.8):
  // si no queda nada que sonar, se lanza un error con el motivo (`sinSonido`); si falta solo una parte, la mezcla lleva `omitidos`
  const faltan = new Set(clips.filter(cl => cl.explicito && !AUD.has(cl.id)).map(cl => cl.id)).size;
  if (faltan && !mezcla) throw Object.assign(new Error('No se ha podido leer el audio del proyecto.'), { sinSonido: `no se ha podido leer ${faltan === 1 ? 'el audio' : 'los ' + faltan + ' audios'} del proyecto (el archivo no se encuentra o el navegador no ha podido decodificarlo)` });
  return mezcla && faltan ? Object.assign(mezcla, { omitidos: faltan }) : mezcla;
}

export { MEDIA_EVENTS, POSTER, URLS, PROXIES, crearProxyAtras, usarOriginales, originalesEnUso, rutaProxy, kindOf, importMedia, ensureMedia, mediaLoaded, mediaMissing, checkMedia, forgetMedia, markFound, mediaUses, fileTime, videoEl, videosAbiertos, MAX_VIVOS, syncVideos, videoClock, stopVideos, prepareVideos, videosParaMiniatura, videoListo, syncSound, hasSound, mixDoc, shiftClip };
