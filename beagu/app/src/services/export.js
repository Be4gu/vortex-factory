import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { H, W, newCanvas, sleep } from '../core/base.js';
import { el, toast } from '../ui/dom.js';
import { WebmMuxer } from './webm.js';
import { guardaEnCanal, guardarEnCanal } from './canal.js';
import { fuentesQueFaltan } from '../engine/fonts.js';
import { exportarMov } from './mov.js';

/* ---------- exportación ---------- */
let DOWNLOADS = null;
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
if (LOCAL) DOWNLOADS = { async save({ filename, data }) {
  const blob = data instanceof Blob ? data : new Blob([data]); const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000); return { status: 'saved' };
} };
/* en claude.ai las descargas llegan después, desde app.js (un import no se puede reasignar desde fuera) */
function setDownloads(v) { DOWNLOADS = v; }
let EXPORT_BUSY = false;
/* la cola de exportación mantiene «ocupado» entre un archivo y el siguiente (el editor no repinta ni suelta los vídeos de la cola en el hueco) */
let HOLD = false;
function setBusy(v) { EXPORT_BUSY = v || HOLD; }
function holdExport(on) { HOLD = on; EXPORT_BUSY = on; }
/* el nombre de un archivo que se descarga: sin los caracteres que Windows no admite (ni «/», que en un ZIP crearía carpetas); igual que la copia .json */
const cleanName = (s, vacio = 'exportacion') => String(s ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().replace(/[. ]+$/, '') || vacio;
/* una pregunta con dos botones sobre un <dialog> (como los demás); true si se elige seguir. Escape = no */
function preguntar(titulo, texto, si, no = 'Cancelar') {
  return new Promise(resolve => {
    const d = el('dialog', { class: 'dialog pregunta', role: 'alertdialog', 'aria-label': titulo });
    const fin = v => { if (d.open) d.close(); d.remove(); resolve(v); };
    d.append(el('div', { class: 'modalcard' }, el('div', { class: 'modalhead' }, el('h2', {}, titulo)), el('p', {}, texto),
      el('div', { class: 'btnrow' }, el('button', { class: 'btn primary', type: 'button', onclick: () => fin(true) }, si), el('button', { class: 'btn', type: 'button', 'data-autofocus': '', onclick: () => fin(false) }, no))));
    d.addEventListener('cancel', e => { e.preventDefault(); fin(false); });
    document.body.append(d); d.showModal();
    /** @type {HTMLElement | null} */ (d.querySelector('[data-autofocus]'))?.focus();
  });
}
/* el MP4 saldría mudo aunque el proyecto tenga sonido: se dice por qué y se pregunta antes de descargarlo (false = cancelar) */
const sinSonido = (porque, parte = false) => preguntar(parte ? 'Vídeo sin parte del sonido' : 'Vídeo sin sonido', `El vídeo saldría sin ${parte ? 'parte del ' : ''}sonido porque ${porque}.`, 'Descargar igualmente');
async function saveFile(filename, data, tipo = '') {
  if (!DOWNLOADS) { toast('Las descargas funcionan con la página abierta en claude.ai.'); return false; }
  filename = cleanName(filename, 'archivo'); // sea quien sea el que llama
  if (guardaEnCanal(filename)) { // O.11: «Guardar en la carpeta del vídeo» elegida en el diálogo de exportar: lo guarda el servidor en la carpeta de vídeos sin pisar nada
    try { const r = await guardarEnCanal(filename, data, tipo); toast('Guardado en ' + r.ruta, 7000); return true; }
    catch (e) { toast('No se ha podido guardar en la carpeta del vídeo (' + (e?.message || e) + '): se descarga como siempre.', 9000); }
  }
  try { await DOWNLOADS.save({ filename, data }); toast(LOCAL ? 'Descargado en tu carpeta de descargas: ' + filename : 'Listo: ' + filename); return true; }
  catch (e) {
    const m = { declined: 'Descarga cancelada.', too_large: 'El archivo es demasiado grande. Prueba con menos fps o menos duración.', rate_limited: 'Ya hay una descarga pendiente: acéptala o espera un momento.', rejected_extension: 'Ese tipo de archivo no se puede descargar aquí.' };
    toast(m[e?.code] || 'No se ha podido descargar (' + (e?.code || 'error') + ').'); return false;
  }
}
function pickMime() { const c = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']; return c.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || ''; }
/* graba en tiempo real: renderAt(t) dibuja en `canvas`.
   cancel = { requested } — si pasa a true, se para y no se descarga nada (I4).
   Mientras graba: tiempo restante en el estado y aviso si la pestaña se oculta (el vídeo saldría a saltos).
   prepare(t): deja listos los vídeos de las capas en t; aquí no se espera (se graba en tiempo real). */
function recordVideo({ canvas, renderAt, duration, fps, filename, onStatus, onProgress, cancel = { requested: false }, prepare = null }) {
  return new Promise(resolve => {
    if (!window.MediaRecorder || !canvas.captureStream) { onStatus('Este navegador no puede grabar vídeo. Usa Chrome o Edge, o exporta la secuencia PNG.'); return resolve(false); }
    const mime = pickMime(); const stream = canvas.captureStream(fps);
    let rec; try { rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 18e6 } : { videoBitsPerSecond: 18e6 }); } catch (e) { onStatus('No se ha podido iniciar la grabación.'); return resolve(false); }
    let aborted = false, hiddenWarned = false;
    const onVis = () => { if (document.hidden) { hiddenWarned = true; toast('Has cambiado de pestaña mientras se graba: el vídeo puede salir a saltos. Vuelve aquí o cancela.', 8000); } };
    document.addEventListener('visibilitychange', onVis);
    const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      setBusy(false); document.removeEventListener('visibilitychange', onVis);
      if (aborted) { onStatus('Exportación cancelada.'); onProgress && onProgress(0); return resolve(false); }
      const ext = (rec.mimeType || mime).includes('mp4') ? 'mp4' : 'webm';
      onStatus(hiddenWarned ? 'Vídeo listo (la pestaña se ocultó durante la grabación: revísalo).' : 'Vídeo listo.'); onProgress && onProgress(1);
      resolve(await saveFile(`${filename}.${ext}`, new Blob(chunks, { type: mime || 'video/webm' })));
    };
    setBusy(true); renderAt(0); rec.start(250); onStatus('Grabando en tiempo real… no cambies de pestaña.');
    const t0 = performance.now(); let lastLeft = -1;
    const step = () => {
      if (cancel.requested) { aborted = true; rec.stop(); return; }
      const t = (performance.now() - t0) / 1000; if (prepare) prepare(Math.min(t, duration)); renderAt(Math.min(t, duration)); onProgress && onProgress(t / duration);
      const left = Math.max(0, Math.ceil(duration - t));
      if (left !== lastLeft) { lastLeft = left; onStatus(`Grabando en tiempo real… quedan ${left} s. No cambies de pestaña.`); }
      if (t < duration) requestAnimationFrame(step); else setTimeout(() => rec.stop(), 120);
    };
    requestAnimationFrame(step);
  });
}
/* ---------- vídeo con WebCodecs: más rápido que el tiempo real y sin depender de la pestaña visible ----------
   Se detecta al cargar. H.264 en MP4 es lo que abre DaVinci; si el navegador no lo codifica, se graba con MediaRecorder.
   ?webcodecs=no en la URL lo desactiva a la fuerza; ?webcodecs=vp9 usa VP9 en MP4 (solo para las pruebas:
   el Chromium de Playwright no trae H.264). */
const WC_FORCE = new URLSearchParams(location.search).get('webcodecs');
/* el nivel del códec depende del tamaño y de los fps (4K necesita nivel 5.x): [píxeles por fotograma máx., muestras por segundo máx., código] */
/** @type {[number, number, string][]} */
const VP9_LEVELS = [[2228224, 83558400, '40'], [2228224, 160432128, '41'], [8912896, 311951360, '50'], [8912896, 588251136, '51'], [8912896, 1176502272, '52']];
/** @type {[number, number, string][]} */
const AVC_LEVELS = [[8192, 245760, '28'], [8192, 522240, '2A'], [22080, 589824, '32'], [36864, 983040, '33'], [36864, 2073600, '34']]; // en macrobloques de 16×16
function codecFor(mux, w, h, fps) {
  if (mux === 'vp9') { const L = VP9_LEVELS.find(([px, sr]) => w * h <= px && w * h * fps <= sr) || VP9_LEVELS[VP9_LEVELS.length - 1]; return 'vp09.00.' + L[2] + '.08'; }
  const mb = Math.ceil(w / 16) * Math.ceil(h / 16), L = AVC_LEVELS.find(([px, sr]) => mb <= px && mb * fps <= sr) || AVC_LEVELS[AVC_LEVELS.length - 1];
  return 'avc1.6400' + L[2];
}
/* 18 Mbit/s a 1080p y 30 fps; crece con los píxeles y los fps (4K a 60 fps: unos 50 Mbit/s) */
const bitrateFor = (w, h, fps) => Math.round(18e6 * Math.sqrt(w * h / (1920 * 1080) * fps / 30));
/** @type {Promise<{ codec: string, mux: 'avc' | 'vp9' } | null>} */
const WEBCODECS = (async () => {
  if (WC_FORCE === 'no' || !window.VideoEncoder || !window.VideoFrame) return null;
  const mux = WC_FORCE === 'vp9' ? 'vp9' : 'avc', codec = codecFor(mux, W, H, 30);
  try { return (await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate: 18e6, framerate: 30 })).supported ? { codec, mux } : null; }
  catch (e) { return null; }
})();
/* WebM VP9 con alfa: Chrome no codifica el alfa por sí mismo (isConfigSupported con alpha: 'keep' da false), así que se codifican
   color y alfa por separado y se juntan en webm.js. Hace falta un VideoEncoder que sepa VP9; se detecta al cargar, como H.264.
   ?webcodecs=no lo desactiva. */
/** @type {Promise<boolean>} */
const WEBM_ALPHA = (async () => {
  if (WC_FORCE === 'no' || !window.VideoEncoder || !window.VideoFrame) return false;
  try { return (await VideoEncoder.isConfigSupported({ codec: codecFor('vp9', W, H, 30), width: W, height: H, bitrate: 8e6, framerate: 30 })).supported === true; }
  catch (e) { return false; }
})();
/* códec de audio para el MP4: AAC si el navegador lo codifica; si no, Opus (el Chromium de las pruebas) */
/** @type {Promise<{ codec: string, mux: 'aac' | 'opus' } | null>} */
const AUDIO_CODEC = (async () => {
  if (!window.AudioEncoder) return null;
  for (const [codec, mux] of /** @type {[string, 'aac' | 'opus'][]} */ ([['mp4a.40.2', 'aac'], ['opus', 'opus']])) {
    try { if ((await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 })).supported) return { codec, mux }; } catch (e) {}
  }
  return null;
})();
/* codifica el audio ya mezclado (AudioBuffer) y lo añade al muxer */
async function encodeAudio(buffer, ac, muxer) {
  /** @type {any} */ let err = null;
  const enc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: e => { err = e; } });
  enc.configure({ codec: ac.codec, sampleRate: buffer.sampleRate, numberOfChannels: 2, bitrate: 192000 });
  const N = 1024, L = buffer.getChannelData(0), R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
  for (let i = 0; i < buffer.length; i += N) {
    const n = Math.min(N, buffer.length - i), data = new Float32Array(n * 2); data.set(L.subarray(i, i + n), 0); data.set(R.subarray(i, i + n), n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: buffer.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i * 1e6 / buffer.sampleRate), data });
    enc.encode(ad); ad.close();
    if (err) throw err;
    if (enc.encodeQueueSize > 8) await yieldTask();
  }
  await enc.flush(); enc.close();
  if (err) throw err;
}
/* cede el turno sin temporizadores (en una pestaña oculta setTimeout se frena a 1 s) */
const yieldTask = () => new Promise(r => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
/* codifica fotograma a fotograma: renderAt(t) dibuja en `canvas` y de ahí sale cada VideoFrame.
   Devuelve null si el códec falla antes de empezar (entonces se graba en tiempo real).
   prepare(t) (opcional): espera a que los vídeos de las capas estén en su fotograma de t. */
async function encodeVideo({ wc, canvas, renderAt, duration, fps, filename, onStatus, onProgress, cancel, audio = null, prepare = null }) {
  const width = canvas.width, height = canvas.height, N = Math.max(1, Math.ceil(duration * fps));
  /** @type {any} */ let err = null, muxer = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { err = e; } });
  try { enc.configure({ codec: codecFor(wc.mux, width, height, fps), width, height, bitrate: bitrateFor(width, height, fps), framerate: fps, ...(wc.mux === 'avc' ? { avc: { format: 'avc' } } : {}) }); }
  catch (e) { if (enc.state !== 'closed') enc.close(); return null; }
  setBusy(true);
  try {
    // audio (opcional): una función que devuelve el sonido de la animación ya mezclado. Va dentro del try: si falla, se dice como cualquier otro error
    const ac = audio ? await AUDIO_CODEC : null;
    if (audio) onStatus('Mezclando el audio…');
    /** @type {any} */ let sound = null, falta = '';
    if (ac) { try { sound = await audio(); } catch (e) { if (e && e.sinSonido) falta = e.sinSonido; else throw e; } } // sinSonido: el motivo, si un audio puesto a propósito no se ha podido leer
    // el proyecto tiene sonido y no va a salir (o va a salir a medias): se avisa y se pregunta antes de gastar el tiempo en el vídeo.
    // (Sin más motivo, un mezclado vacío no avisa: es lo normal con un vídeo sin pista de audio)
    if (audio && (!ac || falta || (sound && sound.omitidos))) {
      const porque = !ac ? 'este navegador no sabe codificar audio (no tiene AudioEncoder)'
        : falta ? falta
        : `${sound.omitidos} ${sound.omitidos === 1 ? 'audio no se ha podido leer y quedaría fuera' : 'audios no se han podido leer y quedarían fuera'}`;
      if (!(await sinSonido(porque, !!sound))) { onProgress(0); onStatus('Exportación cancelada: el vídeo habría salido sin sonido.'); return false; }
    }
    muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: wc.mux, width, height, frameRate: fps }, ...(sound ? { audio: { codec: ac.mux, sampleRate: sound.sampleRate, numberOfChannels: 2 } } : {}), fastStart: 'in-memory' });
    onStatus('Generando el vídeo…');
    const t0 = performance.now();
    for (let f = 0; f < N; f++) {
      if (cancel.requested) { onProgress(0); onStatus('Exportación cancelada.'); return false; }
      if (err) { if (f < 2) return null; throw err; }
      if (prepare) await prepare(f / fps);
      renderAt(f / fps);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(f * 1e6 / fps), duration: Math.round(1e6 / fps) });
      enc.encode(frame, { keyFrame: f % (fps * 2) === 0 }); frame.close();
      while (enc.encodeQueueSize > 4 && !err) await yieldTask();
      if (f % 3 === 0) {
        const left = Math.ceil((performance.now() - t0) / (f + 1) * (N - f - 1) / 1000);
        onProgress(f / N * .95); onStatus(`Generando el vídeo… quedan unos ${left} s.`); await yieldTask();
      }
    }
    await enc.flush();
    if (err) throw err;
    if (sound) { onStatus('Añadiendo el audio…'); await encodeAudio(sound, ac, muxer); }
    muxer.finalize();
    onProgress(1); onStatus('Vídeo listo.');
    setBusy(false);
    return await saveFile(`${filename}.mp4`, new Blob([muxer.target.buffer], { type: 'video/mp4' }));
  } catch (e) { onStatus('Error al generar el vídeo: ' + (e?.message || e)); return false; }
  finally { setBusy(false); if (enc.state !== 'closed') enc.close(); }
}
/* WebM VP9: con alfa (sin fondo) o opaco. Con alfa, cada fotograma se lee del lienzo (ya sin premultiplicar), y se codifican dos
   vídeos VP9: el color (con el alfa a 255) y el alfa (una imagen en grises: Y = alfa, U y V = 128). webm.js los junta.
   Devuelve true/false como los demás; null si el códec falla al empezar. */
async function encodeWebm({ canvas, renderAt, duration, fps, filename, onStatus, onProgress, cancel, prepare = null, alpha = true }) {
  const width = canvas.width, height = canvas.height, N = Math.max(1, Math.ceil(duration * fps)), codec = codecFor('vp9', width, height, fps);
  const bitrate = bitrateFor(width, height, fps), cw = width >> 1, ch = height >> 1;
  const ctx = alpha ? canvas.getContext('2d') : null;
  /** @type {any} */ let err = null;
  /** @type {Map<number, { key: boolean, d: Uint8Array }>} */ const colorOut = new Map(), alphaOut = new Map();
  const collect = map => (chunk) => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d); map.set(chunk.timestamp, { key: chunk.type === 'key', d }); };
  const color = new VideoEncoder({ output: collect(colorOut), error: e => { err = e; } });
  const alphaEnc = alpha ? new VideoEncoder({ output: collect(alphaOut), error: e => { err = e; } }) : null;
  try { color.configure({ codec, width, height, bitrate, framerate: fps }); if (alphaEnc) alphaEnc.configure({ codec, width, height, bitrate: Math.max(1e6, Math.round(bitrate / 4)), framerate: fps }); }
  catch (e) { return null; }
  setBusy(true); onStatus('Generando el vídeo…');
  const t0 = performance.now(), us = f => Math.round(f * 1e6 / fps), dur = Math.round(1e6 / fps);
  const uv = alpha ? new Uint8Array(cw * ch).fill(128) : null;
  try {
    for (let f = 0; f < N; f++) {
      if (cancel.requested) { onProgress(0); onStatus('Exportación cancelada.'); return false; }
      if (err) { if (f < 2) return null; throw err; }
      if (prepare) await prepare(f / fps);
      renderAt(f / fps);
      const key = f % (fps * 2) === 0;
      if (alpha) {
        const img = ctx.getImageData(0, 0, width, height), px = img.data, y = new Uint8Array(width * height);
        for (let i = 0, j = 3; i < y.length; i++, j += 4) { y[i] = px[j]; px[j] = 255; }
        const cf = new VideoFrame(px, { format: 'RGBA', codedWidth: width, codedHeight: height, timestamp: us(f), duration: dur });
        color.encode(cf, { keyFrame: key }); cf.close();
        const af = new VideoFrame(concatPlanes(y, uv, uv), { format: 'I420', codedWidth: width, codedHeight: height, timestamp: us(f), duration: dur });
        alphaEnc.encode(af, { keyFrame: key }); af.close();
      } else {
        const frame = new VideoFrame(canvas, { timestamp: us(f), duration: dur });
        color.encode(frame, { keyFrame: key }); frame.close();
      }
      while ((color.encodeQueueSize > 4 || (alphaEnc && alphaEnc.encodeQueueSize > 4)) && !err) await yieldTask();
      if (f % 3 === 0) {
        const left = Math.ceil((performance.now() - t0) / (f + 1) * (N - f - 1) / 1000);
        onProgress(f / N * .95); onStatus(`Generando el vídeo…${alpha ? ' (con transparencia)' : ''} quedan unos ${left} s.`); await yieldTask();
      }
    }
    await color.flush(); if (alphaEnc) await alphaEnc.flush();
    if (err) throw err;
    const muxer = new WebmMuxer({ width, height, frameRate: fps, alpha });
    for (let f = 0; f < N; f++) {
      const c = colorOut.get(us(f)), a = alphaEnc ? alphaOut.get(us(f)) : null;
      if (!c || (alphaEnc && !a)) throw new Error('el códec no ha devuelto el fotograma ' + f);
      muxer.addFrame(c.d, c.key, us(f), a ? a.d : null);
    }
    const bytes = muxer.finalize();
    setBusy(false); onProgress(1); onStatus('Vídeo listo.');
    return await saveFile(`${filename}.webm`, new Blob([/** @type {any} */ (bytes)], { type: 'video/webm' }));
  } catch (e) { onStatus('Error al generar el vídeo: ' + (e?.message || e)); return false; }
  finally { setBusy(false); for (const enc of [color, alphaEnc]) if (enc && enc.state !== 'closed') enc.close(); }
}
function concatPlanes(...p) { let n = 0; for (const x of p) n += x.length; const out = new Uint8Array(n); let o = 0; for (const x of p) { out.set(x, o); o += x.length; } return out; }
/* vídeo con fondo: WebCodecs si el navegador puede; si no (o si el códec falla al empezar), en tiempo real con MediaRecorder */
/** @param {any} arg */
async function exportVideo({ format = 'mp4', ...o }) {
  if (format === 'webm') { const r = await encodeWebm({ cancel: { requested: false }, ...o }); return r === null ? false : r; }
  const wc = await WEBCODECS;
  if (wc) { const r = await encodeVideo({ wc, cancel: { requested: false }, ...o }); if (r !== null) return r; }
  // la grabación en tiempo real no lleva sonido: si el proyecto lo tiene, se pregunta antes
  if (o.audio && !(await sinSonido('este navegador no puede generar el MP4 por su cuenta y lo graba en tiempo real, y esa grabación no recoge el audio'))) { o.onStatus('Exportación cancelada: el vídeo habría salido sin sonido.'); return false; }
  return recordVideo(o);
}
/* JSZip solo hace falta para la secuencia PNG: se carga la primera vez que se usa */
let JSZIP_LOADING = null;
function loadJSZip() {
  if (window.JSZip) return Promise.resolve(true);
  return JSZIP_LOADING || (JSZIP_LOADING = new Promise(res => {
    const s = document.createElement('script'); s.src = 'jszip.min.js';
    s.onload = () => res(!!window.JSZip); s.onerror = () => { JSZIP_LOADING = null; res(false); };
    document.head.append(s);
  }));
}
async function exportPngSequence({ renderAt, size: [w, h] = [W, H], duration, fps, filename, onStatus, onProgress, cancel = { requested: false }, prepare = null }) {
  onStatus('Preparando el compresor ZIP…');
  if (!(await loadJSZip())) { onStatus('No se ha podido cargar el compresor ZIP. Recarga la página.'); return false; }
  setBusy(true);
  const off = newCanvas(w, h), oc = off.getContext('2d'), N = Math.ceil(duration * fps);
  const zip = new JSZip(), folder = zip.folder(filename);
  try {
    for (let f = 0; f < N; f++) {
      if (cancel.requested) { setBusy(false); onProgress(0); onStatus('Exportación cancelada.'); return false; }
      if (prepare) await prepare(f / fps);
      oc.clearRect(0, 0, w, h); renderAt(oc, f / fps);
      const blob = await new Promise(r => off.toBlob(r, 'image/png'));
      folder.file(`${filename}_${String(f).padStart(5, '0')}.png`, blob);
      if (f % 5 === 0) { onProgress(f / N * .85); onStatus(`Fotograma ${f + 1} de ${N}…`); await sleep(0); }
    }
    onStatus('Comprimiendo…');
    const out = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, m => onProgress(.85 + m.percent / 100 * .15));
    setBusy(false); onProgress(1); onStatus('Secuencia lista.');
    return await saveFile(`${filename}_png.zip`, out);
  } catch (e) { setBusy(false); onStatus('Error al exportar: ' + (e?.message || e)); return false; }
}
export { runExportJob, cleanName, preguntar, DOWNLOADS, LOCAL, setDownloads, EXPORT_BUSY, holdExport, saveFile, pickMime, recordVideo, WEBCODECS, WEBM_ALPHA, AUDIO_CODEC, codecFor, exportVideo, encodeWebm, JSZIP_LOADING, loadJSZip, exportPngSequence };

/* ---------- un trabajo de exportación (el diálogo y la cola lo ejecutan igual) ----------
   job = {
     kind: 'mp4' | 'webm' | 'png' | 'mov', filename, fps,
     from, to: tramo de la animación que se exporta, en segundos,
     size: [ancho, alto] de salida, scale: tamaño de salida / tamaño del lienzo (2 = 4K), withBg: con el fondo (PNG y WebM),
     render(c, t, transparent, scale): pinta la animación en `c` (que ya mide size),
     prepare?(t): espera a que los vídeos de las capas estén en su fotograma de t,
     audio?(dur, from): el sonido ya mezclado (solo MP4 con WebCodecs),
     keyAt?(t): (MOV) lo que identifica la imagen de t; si se repite, el fotograma no se vuelve a pintar (engine/frame-key.js),
     canvas?, afterFrame?: un lienzo ya visible donde ir enseñando el MP4 (el del editor, si mide lo mismo)
   } y io = { onStatus, onProgress, cancel }. Devuelve true si se ha descargado. */
async function runExportJob(job, { onStatus, onProgress, cancel }) {
  const { from, size: [w, h], scale, fps, kind } = job, len = Math.max(.05, job.to - from), filename = cleanName(job.filename);
  const faltan = await fuentesQueFaltan(job.doc);
  if (faltan.length && !(await preguntar('Falta una tipografía', `No se ha podido cargar ${faltan.join(' ni ')}: los textos saldrían con una letra de Windows. Recarga la página y vuelve a exportar.`, 'Exportar igualmente'))) { onStatus('Exportación cancelada: faltaba una tipografía.'); return false; }
  const prepare = job.prepare ? t => job.prepare(from + t) : null;
  if (kind === 'mov') {
    setBusy(true);
    try {
      const r = await exportarMov({ size: [w, h], render: (c, t) => job.render(c, from + t, !job.withBg, scale), duration: len, fps, filename, onStatus, onProgress, cancel, prepare, keyAt: job.keyAt ? t => job.keyAt(from + t) : null });
      if (!r) { onProgress(0); onStatus('Exportación cancelada.'); return false; }
      onProgress(1); onStatus('MOV listo: ' + r.ruta); toast('MOV para DaVinci guardado en ' + r.ruta, 9000); return true;
    } catch (e) { onStatus('Error al generar el MOV: ' + (e?.message || e)); return false; }
    finally { setBusy(false); }
  }
  if (kind === 'png') return exportPngSequence({ size: [w, h], renderAt: (c, t) => job.render(c, from + t, !job.withBg, scale), duration: len, fps, filename, onStatus, onProgress, cancel, prepare });
  const alpha = kind === 'webm' && !job.withBg;
  let canvas = kind === 'mp4' && job.canvas && job.canvas.width === w && job.canvas.height === h ? job.canvas : null;
  if (!canvas) { canvas = newCanvas(w, h); }
  const ctx = canvas.getContext('2d');
  const renderAt = t => { ctx.clearRect(0, 0, w, h); job.render(ctx, from + t, alpha, scale); if (job.afterFrame) job.afterFrame(); };
  return exportVideo({ format: kind, canvas, renderAt, duration: len, fps, filename, onStatus, onProgress, cancel, prepare, alpha, audio: kind === 'mp4' && job.audio ? () => job.audio(len, from) : null });
}
