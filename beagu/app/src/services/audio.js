import { uid } from '../core/base.js';
import { DB } from './db.js';
import { blobDeRegistro, pedirPicos, servidorNode } from './servidor.js';

/* ---------- audio de referencia del Lienzo libre (la voz o la música) ----------
   El archivo se guarda en IndexedDB (en el almacén de imágenes, que guarda cualquier archivo por id) y el
   documento lleva { id, name, offset, vol, inExport }. Aquí quedan el sonido decodificado y su forma de onda. */
/** @type {Map<string, { buffer: AudioBuffer, peaks: Float32Array, mm?: { mn: Float32Array, mx: Float32Array }, chs?: Float32Array[] }>} */
const AUD = new Map();
const PEAKS_PER_S = 50; // un valor de la forma de onda cada 20 ms
let CTX = null;
const ctx = () => CTX || (CTX = new AudioContext());

/* pico de cada tramo de 20 ms (el canal más fuerte), de 0 a 1 */
function peaksOf(buffer) {
  const n = Math.ceil(buffer.duration * PEAKS_PER_S), out = new Float32Array(n), step = buffer.sampleRate / PEAKS_PER_S;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = 0; i < n; i++) { let m = out[i]; const a = Math.floor(i * step), b = Math.min(d.length, Math.floor((i + 1) * step)); for (let j = a; j < b; j += 4) { const v = Math.abs(d[j]); if (v > m) m = v; } out[i] = m; }
  }
  return out;
}
async function decode(blob) { const buffer = await ctx().decodeAudioData(await blob.arrayBuffer()); return { buffer, peaks: peaksOf(buffer) }; }
/** carga un archivo de audio, lo guarda y devuelve los datos para el documento (lanza un error si no se puede leer).
 *  Con `guardar: false` no lo guarda en IndexedDB: lo guarda quien llama (p. ej. en la carpeta medios/ del servidor). */
async function loadAudioFile(file, { guardar = true, id = uid() } = {}) {
  const a = await decode(file); AUD.set(id, a);
  if (guardar) await DB.safe(DB.put('images', { id, blob: file, audio: true }), 'images');
  return { id, name: file.name || 'Audio', offset: 0, vol: 1, inExport: true };
}
/** `file`: ruta en medios/ por si el registro de IndexedDB no está */
async function ensureAudio(id, file = null) {
  if (!id || AUD.has(id)) return AUD.get(id) || null;
  if (DECODING.has(id)) { await DECODING.get(id); if (AUD.has(id)) return AUD.get(id); }
  const rec = await DB.get('images', id).catch(() => null);
  const blob = await blobDeRegistro(rec, file);
  if (blob) { try { AUD.set(id, await decode(blob)); } catch (e) { /* archivo dañado: la escena sigue sin audio */ } }
  return AUD.get(id) || null;
}

/* la forma de onda del sonido de un vídeo (la misma que la del audio de referencia): se decodifica una sola vez por medio y se
   guarda en AUD con sus picos. Un vídeo sin pista de audio (o que el navegador no decodifica) se recuerda para no volver a probarlo.
   Devuelve null si no hay sonido o aún no está el archivo. */
const SIN_SONIDO = new Set();
/** si ya se sabe que ese medio no tiene sonido (o no se puede decodificar) */
const noSound = id => SIN_SONIDO.has(id);
/** olvida el sonido decodificado de un medio (y que no tenía): se va a sustituir su archivo */
function forgetSound(id) { AUD.delete(id); SIN_SONIDO.delete(id); ONDAS.delete(id); ERR_SONIDO.delete(id); DECODING.delete(id); }
/* N.1: con el servidor de Node, la onda de un vídeo la saca ffmpeg (medios/picos/) y llega en un instante; el sonido se decodifica después, en
   segundo plano y desde un M4A aparte (no desde el vídeo entero). Mientras tanto la onda se dibuja con ONDAS y el clip ya existe (cargando). */
/** @type {Map<string, { buffer: null, peaks: Float32Array, cols: { pps: number, mn: number[], mx: number[] }, dur: number, server: true }>} */
const ONDAS = new Map();
const ERR_SONIDO = new Set(); // tiene sonido pero no se ha podido leer (distinto de «sin sonido»)
/** @type {Map<string, Promise<void>>} */
const DECODING = new Map();
const AUDIO_EVENTS = { onChange: () => {} };
/** 'ok' (listo para sonar) | 'cargando' (la onda ya está, el sonido se está leyendo) | 'sin' (el vídeo no tiene sonido) | 'error' (tiene, pero no se ha podido leer) | 'desconocido' */
function estadoSonido(id) {
  if (AUD.has(id)) return 'ok'; if (DECODING.has(id)) return 'cargando'; if (ERR_SONIDO.has(id)) return 'error'; if (SIN_SONIDO.has(id)) return 'sin';
  return ONDAS.has(id) ? 'cargando' : 'desconocido';
}
/** ¿tiene sonido (aunque aún se esté leyendo)? */
const tieneSonido = id => AUD.has(id) || ONDAS.has(id);
function ondaDeServidor(r) {
  const n = Math.floor(r.mn.length / 2), peaks = new Float32Array(n);
  for (let i = 0; i < n; i++) peaks[i] = Math.max(Math.abs(r.mn[2 * i]), Math.abs(r.mx[2 * i]), Math.abs(r.mn[2 * i + 1]), Math.abs(r.mx[2 * i + 1])) / 127;
  return { buffer: null, peaks, cols: { pps: r.pps, mn: r.mn, mx: r.mx }, dur: r.mn.length / r.pps, server: /** @type {true} */ (true) };
}
function decodificarAtras(id, file, audioAparte) {
  if (DECODING.has(id) || AUD.has(id)) return;
  const p = (async () => {
    const rec = await DB.get('images', id).catch(() => null);
    const blob = (audioAparte && await blobDeRegistro(null, audioAparte)) || await blobDeRegistro(rec, file); // el M4A pequeño y, si no, el archivo
    if (!blob) throw new Error('sin archivo');
    AUD.set(id, await decode(blob));
  })().then(() => AUDIO_EVENTS.onChange()).catch(() => { ERR_SONIDO.add(id); AUDIO_EVENTS.onChange(); }).finally(() => { DECODING.delete(id); });
  DECODING.set(id, p);
}
async function ensureWave(id, file = null) {
  if (!id || SIN_SONIDO.has(id)) return null;
  if (AUD.has(id)) return AUD.get(id);
  if (ONDAS.has(id)) return ONDAS.get(id);
  const srv = file && /^medios\//.test(file) ? await servidorNode() : null;
  if (srv && srv.ffmpeg) {
    try {
      const r = await pedirPicos(file);
      if (!r.tieneAudio) { SIN_SONIDO.add(id); return null; }
      ONDAS.set(id, ondaDeServidor(r)); decodificarAtras(id, file, r.audio);
      return ONDAS.get(id);
    } catch (e) { /* el servidor no ha podido: se hace en el navegador como siempre */ }
  }
  const rec = await DB.get('images', id).catch(() => null);
  const blob = await blobDeRegistro(rec, file);
  if (!blob) return null;
  try { AUD.set(id, await decode(blob)); } catch (e) { SIN_SONIDO.add(id); }
  return AUD.get(id) || null;
}

/* ---------- onda a la resolución de la pantalla ----------
   Los picos de 20 ms (peaks) bastan para ver la forma de un clip entero, pero con zoom se ven a bloques. Para dibujar con nitidez se
   calcula el mínimo y el máximo de CADA columna de píxeles directamente sobre las muestras. Para que no cueste con clips largos, se
   guarda (una vez por medio, al dibujar la primera vez) el mínimo y el máximo de cada bloque de 256 muestras de todos los canales:
   una columna con muchas muestras suma bloques enteros y solo lee sueltas las de los bordes. */
const BLOCK = 256;
function blocksOf(A) {
  if (A.mm) return A.mm;
  const b = A.buffer, n = Math.ceil(b.length / BLOCK), mn = new Float32Array(n).fill(Infinity), mx = new Float32Array(n).fill(-Infinity);
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      let lo = mn[i], hi = mx[i]; const e = Math.min(d.length, (i + 1) * BLOCK);
      for (let j = i * BLOCK; j < e; j++) { const v = d[j]; if (v < lo) lo = v; if (v > hi) hi = v; }
      mn[i] = lo; mx[i] = hi;
    }
  }
  return (A.mm = { mn, mx });
}
/* lo mismo con la onda que hizo el servidor (una pareja mín/máx cada centésima de segundo, de -127 a 127) */
function waveServidor(C, t0, t1, cols) {
  const out = new Float32Array(cols * 2), n = C.mn.length, spc = (t1 - t0) * C.pps / cols;
  for (let j = 0; j < cols; j++) {
    const a = Math.max(0, Math.floor(t0 * C.pps + j * spc)), e = Math.min(n, Math.max(Math.ceil(t0 * C.pps + (j + 1) * spc), a + 1));
    if (e <= a) continue;
    let lo = 127, hi = -127; for (let k = a; k < e; k++) { if (C.mn[k] < lo) lo = C.mn[k]; if (C.mx[k] > hi) hi = C.mx[k]; }
    if (hi >= lo) { out[j * 2] = Math.max(-1, lo / 127); out[j * 2 + 1] = Math.min(1, hi / 127); }
  }
  return out;
}
/** mínimo y máximo (de -1 a 1) de `cols` columnas iguales que cubren del segundo t0 al t1 del archivo: Float32Array [min0, max0, min1, max1…].
 *  Lo que cae fuera del archivo queda en 0, 0 (silencio). */
function waveColumns(A, t0, t1, cols) {
  if (!A.buffer) return waveServidor(A.cols, t0, t1, cols);
  const b = A.buffer, sr = b.sampleRate, N = b.length, { mn, mx } = blocksOf(A), out = new Float32Array(cols * 2), spc = (t1 - t0) * sr / cols;
  // las muestras de cada canal se piden una sola vez por medio: en navegadores con protección de huella (Brave) cada getChannelData repasa el sonido entero,
  // y pedirlas en cada repintado de la línea de tiempo (zoom, desplazamiento, paso de página al reproducir) costaba varios milisegundos por onda
  let chs = A.chs; if (!chs) { chs = A.chs = []; for (let c = 0; c < b.numberOfChannels; c++) chs.push(b.getChannelData(c)); }
  for (let j = 0; j < cols; j++) {
    const s0 = Math.round(t0 * sr + j * spc), a = Math.max(0, s0), e = Math.min(N, Math.max(Math.round(t0 * sr + (j + 1) * spc), s0 + 1));
    if (e <= a) continue;
    let lo = Infinity, hi = -Infinity;
    const raw = (x0, x1) => { for (const d of chs) for (let k = x0; k < x1; k++) { const v = d[k]; if (v < lo) lo = v; if (v > hi) hi = v; } };
    const b0 = Math.ceil(a / BLOCK), b1 = Math.floor(e / BLOCK);
    if (b1 > b0) {
      raw(a, b0 * BLOCK); raw(b1 * BLOCK, e);
      for (let k = b0; k < b1; k++) { if (mn[k] < lo) lo = mn[k]; if (mx[k] > hi) hi = mx[k]; }
    } else raw(a, e);
    if (hi >= lo) { out[j * 2] = Math.max(-1, lo); out[j * 2 + 1] = Math.min(1, hi); }
  }
  return out;
}

/* golpes (inicio de sílabas, golpes de la música): subidas de energía claras sobre la media del último segundo.
   Devuelve instantes de la línea de tiempo (con el desplazamiento del audio), a 0,25 s como poco entre sí */
function detectBeats(audio, dur, max = 60) {
  const a = AUD.get(audio.id); if (!a) return [];
  const p = a.peaks, win = PEAKS_PER_S, out = [], top = p.reduce((m, v) => Math.max(m, v), 0);
  let last = -Infinity;
  for (let i = 1; i < p.length; i++) {
    let s = 0; const from = Math.max(0, i - win); for (let j = from; j < i; j++) s += p[j]; const avg = s / Math.max(1, i - from);
    const t = i / PEAKS_PER_S + (audio.offset || 0);
    if (t < 0 || t > dur) continue;
    if (p[i] > avg * 1.6 && p[i] > top * .3 && p[i] >= p[i - 1] && t - last >= .25) { out.push(Math.round(t * 100) / 100); last = t; if (out.length >= max) break; }
  }
  return out;
}

/* reproducción junto al cabezal: varios clips a la vez (el audio de referencia y las capas de audio).
   clip = { key, id, at, end?, vol }: at = segundo del archivo que corresponde al cabezal (negativo: aún no empieza),
   end = segundo del archivo donde se corta. Cada clip se sincroniza en cada fotograma y se vuelve a lanzar si se ha ido. */
/** @type {Map<string, { src: AudioBufferSourceNode, gain: GainNode, t0: number, c0: number, rate: number, id: string, end: number, from0: number }>} */
const PLAYS = new Map();
function stopClip(key) { const P = PLAYS.get(key); if (!P) return; try { P.src.stop(); } catch (e) {} PLAYS.delete(key); }
function stopAudio() { for (const k of [...PLAYS.keys()]) stopClip(k); }
/* Devuelve lo que el sonido que ya está sonando va por delante del cabezal (s; negativo = por detrás; null si no suena nada):
   con eso el editor acerca el cabezal al reloj del sonido, y un desfase pequeño nunca llega a los 50 ms que obligan a relanzar un clip (se oiría un salto) */
function syncClips(clips, playing, rate) {
  const keep = new Set(); let suma = 0, n = 0;
  if (playing && rate > 0) for (const cl of clips) {
    const a = AUD.get(cl.id); if (!a) continue;
    const c = ctx(), end = Math.min(a.buffer.duration, cl.end ?? Infinity), P = PLAYS.get(cl.key);
    const from0 = cl.from ?? 0; // segundo del archivo donde empieza el tramo; `at` puede ser menor (aún no ha empezado)
    if (cl.at >= end) continue;
    keep.add(cl.key);
    // la fuente vale mientras siga siendo la del clip: mismo archivo, velocidad, final y principio del tramo (si el clip se alarga o se recorta, la ya lanzada sonaría de menos o arrancaría a destiempo) y en su sitio
    const e = P ? P.t0 + (c.currentTime - P.c0) * rate - cl.at : NaN;
    if (P && P.id === cl.id && P.rate === rate && Math.abs(P.end - end) < 1e-3 && Math.abs(P.from0 - from0) < 1e-3 && Math.abs(e) < .05) { P.gain.gain.value = cl.vol ?? 1; suma += e; n++; continue; }
    stopClip(cl.key);
    if (c.state === 'suspended') c.resume();
    const src = c.createBufferSource(), gain = c.createGain(); src.buffer = a.buffer; src.playbackRate.value = rate; gain.gain.value = cl.vol ?? 1;
    src.connect(gain).connect(c.destination);
    // si el clip empieza más tarde que el cabezal, se lanza con retraso; y se para donde se corta
    const wait = Math.max(0, from0 - cl.at) / rate, from = Math.max(from0, cl.at);
    src.start(c.currentTime + wait, from, end - from);
    PLAYS.set(cl.key, { src, gain, t0: cl.at, c0: c.currentTime, rate, id: cl.id, end, from0 });
  }
  for (const k of [...PLAYS.keys()]) if (!keep.has(k)) stopClip(k);
  return n ? suma / n : null;
}
/* el audio de referencia solo (como en F.2) */
function syncAudio(audio, t, playing, rate) { syncClips(audio ? [refClip(audio, t)] : [], playing, rate); }
const refClip = (audio, t) => ({ key: 'ref', id: audio.id, at: t - (audio.offset || 0), vol: audio.vol ?? 1 });

/* mezcla de los `dur` segundos de la animación, para el vídeo.
   clip = { id, when, offset, length?, vol }: suena desde el segundo `when` de la animación, a partir del segundo `offset` del archivo */
async function mixClips(clips, dur, sampleRate = 48000) {
  const ok = clips.filter(cl => AUD.has(cl.id)); if (!ok.length) return null;
  const oc = new OfflineAudioContext(2, Math.max(1, Math.ceil(dur * sampleRate)), sampleRate);
  for (const cl of ok) {
    const src = oc.createBufferSource(), gain = oc.createGain(); src.buffer = AUD.get(cl.id).buffer; gain.gain.value = cl.vol ?? 1;
    src.connect(gain).connect(oc.destination);
    if (cl.length != null && Number.isFinite(cl.length)) src.start(cl.when, cl.offset, Math.max(0, cl.length)); else src.start(cl.when, cl.offset);
  }
  return oc.startRendering();
}
/* el audio de referencia (desplazamiento y volumen); from = segundo de la animación donde empieza la mezcla */
function refMixClip(audio, from = 0) { const at = from - (audio.offset || 0); return { id: audio.id, when: Math.max(0, -at), offset: Math.max(0, at), vol: audio.vol ?? 1 }; }
async function mixAudio(audio, dur, from = 0, sampleRate = 48000) { return mixClips([refMixClip(audio, from)], dur, sampleRate); }

export { AUD, PEAKS_PER_S, ctx as audioCtx, loadAudioFile, ensureAudio, ensureWave, noSound, estadoSonido, tieneSonido, ONDAS, AUDIO_EVENTS, forgetSound, waveColumns, detectBeats, syncAudio, syncClips, refClip, stopAudio, mixAudio, mixClips, refMixClip };
