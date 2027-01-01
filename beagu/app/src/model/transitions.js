/* ---------- transiciones entre dos clips seguidos ----------
   La transición se guarda en el clip que ENTRA: L.trans = { tipo, dur } y vale mientras justo antes, en su misma pista, haya otro vídeo u otra foto.
   No cambia los tiempos ni el sonido: empieza en el corte (o lo reparte a los dos lados) y, si hace falta, el clip que sale sigue corriendo por debajo
   con lo que le queda de archivo (si no le queda, se queda en su último fotograma). Al pintar, `conTransiciones` cambia los dos clips por copias con su
   animación de entrada y de salida; el documento no se toca. Todo puro, sin DOM. */
/** @type {[string, string, string, number][]} */
const LISTA = [
  ['fundido', 'Fundido', 'Una imagen se convierte en la otra. Para el paso del tiempo.', .5],
  ['negro', 'Fundido a negro', 'Se apaga y se enciende. Para cambiar de día o de tema.', .8],
  ['destello', 'Destello', 'Un golpe de luz blanca. Para un momento fuerte.', .4],
  ['zoom', 'Zoom', 'La cámara se lanza hacia dentro y aparece en el clip siguiente.', .5],
  ['latigazo', 'Latigazo', 'Barrido rápido y borroso, como girar la cámara de golpe.', .4],
  ['empuje', 'Empuje', 'El clip nuevo entra por la derecha y empuja al anterior.', .5],
  ['barrido', 'Barrido', 'El clip nuevo se descubre de izquierda a derecha.', .5],
  ['circulo', 'Círculo', 'El clip nuevo se abre en un círculo desde el centro.', .6],
];
const TRANS = new Map(LISTA.map(([id, nombre, desc, dur]) => [id, { id, nombre, desc, dur }]));
/* las que se reparten a los dos lados del corte: cada clip hace su mitad sin salirse de su tiempo */
const A_LOS_LADOS = new Set(['negro', 'destello', 'zoom']);
const TIPOS = new Set(['video', 'image']), JUNTOS = .05, MIN = .1, MAX = 2;

/** { tipo, dur } válido o null (lo que llegue de un archivo o de Claude; vale también solo el nombre) */
function normTrans(v) {
  const o = typeof v === 'string' ? { tipo: v } : v; if (!o || typeof o !== 'object' || !TRANS.has(o.tipo)) return null;
  return { tipo: o.tipo, dur: Math.round(Math.min(MAX, Math.max(MIN, Number.isFinite(+o.dur) && +o.dur > 0 ? +o.dur : TRANS.get(o.tipo).dur)) * 100) / 100 };
}
/** el clip que acaba justo donde empieza B, en su pista (null si no hay) */
const anteriorA = (doc, B) => (B.track && TIPOS.has(B.type) && !B.en ? doc.layers.find(A => A !== B && A.track === B.track && TIPOS.has(A.type) && !A.en && Math.abs(A.end - B.start) < JUNTOS && A.start < B.start - JUNTOS) || null : null);
/** los cortes entre dos clips seguidos: [{ A, B, at }], por orden */
const cortes = doc => doc.layers.map(B => ({ A: anteriorA(doc, B), B, at: B.start })).filter(c => c.A).sort((x, y) => x.at - y.at);
/** cuánto dura de verdad la transición de B (no más de lo que dan los dos clips) */
const duracion = (A, B) => Math.min(B.trans.dur, (B.end - B.start) * .9, (A.end - A.start) * .9);

/** El documento que se pinta: igual que `doc`, con las parejas en transición cambiadas por sus copias animadas (el mismo objeto si no hay ninguna) */
function conTransiciones(doc) {
  if (!doc.layers.some(L => L.trans)) return doc;
  const cambio = new Map(), de = L => cambio.get(L) || L;
  for (const B of doc.layers) {
    if (!B.trans || B.hidden) continue; const A = anteriorA(doc, B); if (!A || A.hidden) continue;
    const id = 't:' + B.trans.tipo, d = duracion(A, B), lados = A_LOS_LADOS.has(B.trans.tipo), m = lados ? d / 2 : d;
    cambio.set(A, { ...de(A), end: lados ? B.start : B.start + d, outAnim: id, outDur: m, outEase: undefined, outAmt: undefined, ...(lados ? {} : { colaDe: A.end }) });
    cambio.set(B, { ...de(B), inAnim: id, inDur: m, inEase: undefined, inAmt: undefined });
  }
  if (!cambio.size) return doc;
  // el que entra se pinta por encima del que sale (son de la misma pista: manda el orden de la lista)
  const layers = doc.layers.map(de); for (const [A, A2] of cambio) { if (!A2.colaDe) continue; const B = doc.layers.find(x => x.trans && anteriorA(doc, x) === A), i = layers.indexOf(A2), j = layers.indexOf(de(B)); if (j < i) { layers.splice(j, 1); layers.splice(layers.indexOf(A2) + 1, 0, de(B)); } }
  return { ...doc, layers };
}
/** pone (o quita, con null) la misma transición en todos los cortes de una pista; sin `track`, en todas. -> cuántos */
function ponerEnTodos(doc, v, track = null) { const t = v && normTrans(v); let n = 0; for (const { B } of cortes(doc)) if (!track || B.track === track) { if (t) B.trans = { ...t }; else delete B.trans; n++; } return n; }

export { LISTA, TRANS, A_LOS_LADOS, normTrans, anteriorA, cortes, duracion, conTransiciones, ponerEnTodos };
