import { editorDefaults } from './defaults.js';
import { docSize } from './formats.js';
import { agruparCues, normalizeCues, repartirPalabras } from './subtitles.js';
import { isMedia, placeLayer, separateOverlaps, trackById } from './tracks.js';

/* ============================================================
   SUBTÍTULOS POR PISTA (Fase I.2)
   Lo de aquí es puro (sin DOM ni red): elige los clips de una pista que cuentan, y pone en el documento la capa «subtitulos» con las frases que
   calcula el servidor (servidor/subtitular.cjs: las palabras de las transcripciones de los medios originales, ya a tiempo de la línea de tiempo).
   La capa recuerda de qué pista sale (`fuente: { pista, nombre }`) para poder actualizarla tras recortar, mover o quitar clips.
   ============================================================ */
/** @typedef {{ id: string, medio: string, from: number, start: number, end: number, speed: number, dur: number }} ClipPista */
const r3 = v => Math.round(v * 1000) / 1000;
const r2 = v => Math.round(v * 100) / 100;

/** Los clips de la pista que se subtitulan, por orden: se salta lo silenciado (la pista, el clip, volumen 0) y un vídeo cuyo sonido va en otro clip.
 *  -> { clips, omitidos: [{ nombre, motivo }] } */
function clipsDePista(doc, trackId) {
  const tr = trackById(doc, trackId), clips = [], omitidos = [];
  if (!tr) return { clips, omitidos };
  const nombre = L => L.name || L.file || L.type;
  for (const L of doc.layers.filter(x => x.track === trackId && isMedia(x)).sort((a, b) => a.start - b.start)) {
    const m = (doc.media || []).find(x => x.id === L.src);
    const motivo = tr.muted ? 'la pista está en silencio' : L.muted || (L.vol ?? 1) <= 0 ? 'está silenciado' : L.hidden ? 'está oculto' : L.type === 'video' && L.silent ? 'su sonido va en otro clip' : !m ? 'su medio no está en el proyecto' : '';
    if (motivo) { omitidos.push({ nombre: nombre(L), motivo }); continue; }
    clips.push({ id: L.id, medio: L.src, from: L.from || 0, start: L.start, end: L.end, speed: L.speed > 0 ? L.speed : 1, dur: m.dur || 0 });
  }
  return { clips, omitidos };
}

/** Frases de la línea de tiempo (segundos del montaje) -> frases de la capa (segundos desde su principio), dentro de la duración `dur`.
 *  `prev`: la capa que se actualiza; las frases que el usuario corrigió a mano (su texto ya no es el automático) y cuyo texto automático no ha cambiado
 *  conservan su texto. -> { cues, start, end, conservadas } o null si no queda ninguna frase */
function cuesDeLaCapa(cues, dur, prev = null) {
  const vis = cues.filter(c => c.desde < dur - .05);
  if (!vis.length) return null;
  const start = Math.max(0, Math.floor(vis[0].desde * 100) / 100);
  const editadas = new Map((prev && Array.isArray(prev.cues) ? prev.cues : []).filter(c => c.ref && typeof c.auto === 'string' && c.texto !== c.auto).map(c => [c.ref, c]));
  let conservadas = 0;
  const rel = vis.map(c => {
    const o = { ...c, desde: r3(c.desde - start), hasta: r3(Math.min(c.hasta, dur) - start), palabras: c.palabras.map(w => ({ texto: w.texto, desde: r3(w.desde - start), hasta: r3(Math.min(w.hasta, dur) - start) })) };
    const e = c.ref && editadas.get(c.ref);
    if (e && e.auto === c.auto) {
      const ws = String(e.texto).split(/\s+/).filter(Boolean);
      o.texto = ws.join(' '); conservadas++;
      o.palabras = ws.length === o.palabras.length ? o.palabras.map((w, i) => ({ ...w, texto: ws[i] })) : repartirPalabras(o.texto, o.desde, o.hasta);
    }
    return o;
  });
  const out = normalizeCues(rel, dur - start).cues;
  if (!out.length) return null;
  return { cues: out, start: r3(start), end: r3(Math.min(dur, start + out[out.length - 1].hasta + .2)), conservadas };
}

/** capa «subtitulos» de esa pista (la que recuerda de dónde sale), si ya hay una */
const capaDePista = (doc, trackId) => doc.layers.find(L => L.type === 'subtitulos' && L.fuente && L.fuente.pista === trackId) || null;

/** Pone las frases en el documento: actualiza la capa de esa pista (conservando su estilo y las frases corregidas) o crea una nueva.
 *  `cues`: las del servidor. -> { L, creada, cues: nº de frases, palabras, conservadas } o { vacia: true } si no hay ninguna */
function aplicarSubtitulosPista(doc, track, cues) {
  const [W, H] = docSize(doc), prev = capaDePista(doc, track.id);
  // las capas nuevas (y las que ya iban en grupos) parten las frases en grupos de 2 palabras / 10 letras; una capa guardada con frases enteras no cambia al actualizarla
  const r = cuesDeLaCapa(!prev || prev.agrupa ? agruparCues(cues) : cues, doc.dur, prev);
  if (!r) return { vacia: true };
  const fuente = { pista: track.id, nombre: track.name };
  let L = prev;
  if (prev) { prev.cues = r.cues; prev.start = r.start; prev.end = r.end; prev.fuente = fuente; delete prev.voz; }
  else {
    L = /** @type {any} */ (Object.assign(editorDefaults.base(W, H, { start: r.start, end: r.end }), editorDefaults.subtitulos(W, H, r.cues), { name: 'Subtítulos de ' + track.name, fuente }));
    placeLayer(doc, L);
  }
  separateOverlaps(doc, [], [L]);
  return { L, creada: !prev, cues: r.cues.length, palabras: r.cues.reduce((n, c) => n + c.palabras.length, 0), conservadas: r.conservadas };
}

/** resumen de un recurso de transcripción (lo que guarda doc.transcripciones) a partir de lo que cuenta el servidor */
function recursoDeTranscripcion(res, medio) {
  return { id: res.clave, medio, archivo: res.archivo, desde: r2(res.desde || 0), dur: r2(res.dur || 0), palabras: res.palabras | 0, frases: res.frases | 0, ...(res.idioma ? { idioma: res.idioma } : {}) };
}
/** apunta los recursos que faltan en doc.transcripciones; devuelve cuántos ha añadido */
function registrarRecursos(doc, lista) {
  const have = new Set((doc.transcripciones || []).map(t => t.id)); let n = 0;
  for (const r of lista) { if (!r || have.has(r.id)) continue; (doc.transcripciones || (doc.transcripciones = [])).push(r); have.add(r.id); n++; }
  return n;
}

export { clipsDePista, cuesDeLaCapa, capaDePista, aplicarSubtitulosPista, recursoDeTranscripcion, registrarRecursos };
