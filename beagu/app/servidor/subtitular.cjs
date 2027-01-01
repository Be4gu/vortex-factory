'use strict';
/* Subtítulos de una pista (Fase I.2): pasa las palabras de las transcripciones de los MEDIOS ORIGINALES al tiempo del montaje.
   Cada clip de la pista enseña un tramo del medio [from, from + (end − start) · velocidad] en la línea de tiempo desde `start`:
   t_linea = start + (t_medio − from) / velocidad. Se descartan las palabras que quedan fuera de lo que se ve, las que cortan un borde se recortan,
   y las frases se parten con el mismo troceo de siempre (frasesCortas) pero NUNCA cruzan un corte: dos clips solo se tratan como uno si siguen
   pegados en la línea de tiempo Y en el medio (un clip cortado en dos con C). Sin dependencias salvo whisper.cjs (el troceo en frases). */
const { frasesCortas } = require('./whisper.cjs');

const r3 = v => Math.round(v * 1000) / 1000;
const TOL = .03; // lo que se tolera de hueco o solape entre dos clips cortados en el mismo punto (un fotograma)

/** clips = [{ src, from, start, end, speed? }] (src: id o ruta del medio). Devuelve los tramos continuos, por orden de línea de tiempo:
 *  [{ src, from, start, end, speed, clips }]; dos clips seguidos del mismo medio se juntan si siguen pegados en ambos tiempos. */
function tramosDeClips(clips) {
  const ok = (clips || []).filter(c => c && c.src !== undefined && Number.isFinite(+c.start) && Number.isFinite(+c.end) && +c.end > +c.start)
    .map(c => ({ src: c.src, from: Math.max(0, +c.from || 0), start: +c.start, end: +c.end, speed: +c.speed > 0 ? +c.speed : 1, clips: 1 }))
    .sort((a, b) => a.start - b.start);
  const out = [];
  for (const c of ok) {
    const u = out[out.length - 1];
    if (u && u.src === c.src && u.speed === c.speed && Math.abs(u.end - c.start) <= TOL && Math.abs(u.from + (u.end - u.start) * u.speed - c.from) <= TOL * c.speed) { u.end = c.end; u.clips++; }
    else out.push(c);
  }
  return out;
}
/** lo que se oye de cada tramo en el medio: [[desde, hasta]] por src (para saber qué transcribir) */
function intervalosPorMedio(tramos) {
  const m = new Map();
  for (const t of tramos) { if (!m.has(t.src)) m.set(t.src, []); m.get(t.src).push([t.from, t.from + (t.end - t.start) * t.speed]); }
  return m;
}

/** ¿cuenta esta palabra en el tramo? Entera sí; si corta un borde, solo si queda al menos 0,08 s (o el 40 % de la palabra) dentro. */
function dentro(w, m0, m1) {
  const solape = Math.min(w.hasta, m1) - Math.max(w.desde, m0), dur = Math.max(.001, w.hasta - w.desde);
  return solape >= Math.min(.4 * dur, .08);
}

/** Subtítulos del montaje.
 *  clips: los de la pista ([{ src, from, start, end, speed? }]); palabras: (src) => [{ texto, desde, hasta }] en segundos del medio.
 *  Devuelve { cues: [{ desde, hasta, texto, palabras, ref, auto }] (segundos de la LÍNEA DE TIEMPO), tramos } */
function subtitular(clips, palabras, { frases = {} } = {}) {
  const tramos = tramosDeClips(clips), cues = [];
  for (const t of tramos) {
    const m0 = t.from, m1 = t.from + (t.end - t.start) * t.speed;
    const ws = (palabras(t.src) || []).filter(w => w.hasta > m0 && w.desde < m1 && dentro(w, m0, m1)).map(w => {
      const a = Math.max(w.desde, m0), b = Math.min(w.hasta, m1), d = r3(t.start + (a - m0) / t.speed);
      return { texto: w.texto, desde: d, hasta: Math.min(t.end, Math.max(r3(t.start + (b - m0) / t.speed), d + .02)), m: w.desde };
    });
    if (!ws.length) continue;
    for (const f of frasesCortas(ws, frases)) {
      const hasta = r3(Math.min(f.hasta, t.end)); // ni un margen de más pasa del corte
      if (hasta <= f.desde) continue;
      cues.push({ desde: r3(f.desde), hasta, texto: f.texto, palabras: f.palabras.map(w => ({ texto: w.texto, desde: w.desde, hasta: Math.min(w.hasta, hasta) })), ref: `${t.src}:${Math.round(f.palabras[0].m * 100)}`, auto: f.texto });
    }
  }
  cues.sort((a, b) => a.desde - b.desde);
  for (let i = 1; i < cues.length; i++) if (cues[i].desde < cues[i - 1].hasta) { cues[i - 1].hasta = cues[i].desde; for (const w of cues[i - 1].palabras) w.hasta = Math.min(w.hasta, cues[i].desde); }
  return { cues: cues.filter(c => c.hasta - c.desde >= .02), tramos };
}

module.exports = { tramosDeClips, intervalosPorMedio, subtitular, dentro };
