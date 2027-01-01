'use strict';
/* Tomas falsas y muletillas (Fase P.3).
   El usuario graba arrancando muchas veces («parte 2 de la recu… no, joder, parte 2 de la recuperación…»). A partir de las palabras con su tiempo se decide qué
   tramos del bruto se quedan y cuáles se quitan, y por qué:
   - «arranque repetido»: la misma frase empezada varias veces; se queda la última (todo lo anterior hasta ella se quita).
   - «corrección»: una muletilla de corrección («¿qué digo?», «no, perdón», «vale, vale», «espera»…) y lo que corrige: desde la última vez que se dijo lo mismo
     que viene después, o la frase en curso si acaba en la muletilla.
   - «frase cortada»: una frase corta que se queda a medias (acaba en puntos suspensivos, o en «de», «que», «y»… seguido de una pausa larga) y lo que viene después la retoma: sin retomarla es la misma frase con una pausa.
   - «muletilla»: un tramo que es solo «joder», «vale», «tío»…
   Sin dependencias; lógica pura sobre [{ texto, desde, hasta }] (segundos del archivo). Es la base de premontar (O.10) y de tomas:"limpias" en los shorts. */

const norm = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const r3 = v => Math.round(v * 1000) / 1000;
const FIN = /[.?!…]["”»)]*$/, COMA = /[,;:.?!…]["”»)]*$/, PUNTOS = /(\.\.\.|…)["”»)]*$/;
const RELLENO = new Set(['y', 'que', 'pues', 'bueno', 'asi', 'vale', 'no', 'pero', 'ya', 'es', 'entonces', 'eh', 'mm', 'mmm', 'em', 'a', 'o', 'sea', 'osea']);
const TRIVIAL = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'de', 'del', 'en', 'que', 'y', 'a', 'se', 'lo', 'me', 'mi', 'es', 'por', 'con', 'para', 'si', 'no', 'al', 'su', 'te', 'tu']);
const FLOJAS = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'de', 'del', 'al', 'en', 'y', 'o', 'que', 'con', 'por', 'para', 'sin', 'se', 'su', 'mi', 'tu', 'lo', 'le', 'me', 'te', 'como', 'pero', 'si', 'a']);
const SUELTAS = new Set(['joder', 'vale', 'tio', 'bueno', 'eh', 'ay', 'uf', 'hostia', 'ostras', 'mm', 'mmm', 'em', 'nada', 'espera', 'perdon', 'no', 'digo', 'si', 'venga', 'ya', 'va', 'corta', 'tonto', 'eres', 'pillado']);
/* muletillas de corrección: cada una es la lista de palabras normalizadas; `solo`: solo cuenta al principio de una frase o tras una coma */
const CUES = [
  { p: ['y', 'que', 'digo'] }, { p: ['que', 'digo'] }, { p: ['digo'], solo: true }, { p: ['no', 'perdon'] }, { p: ['vale', 'perdon'] }, { p: ['perdon'], solo: true },
  { p: ['vale', 'vale'] }, { p: ['no', 'no', 'no'] }, { p: ['ah', 'bueno', 'espera'] }, { p: ['a', 'ver', 'espera'] }, { p: ['no', 'espera'] }, { p: ['bueno', 'espera'] }, { p: ['espera'], solo: true },
  { p: ['me', 'he', 'liado'] }, { p: ['me', 'he', 'equivocado'] }, { p: ['me', 'he', 'trabado'] }, { p: ['me', 'quedo', 'pillado'] }, { p: ['otra', 'vez'], solo: true, exacto: true }, { p: ['joder'], solo: true },
  { p: ['eres', 'tonto'], comentario: true }, { p: ['tu', 'entiendes'], comentario: true }, { p: ['no', 'me', 'sale'], comentario: true }, { p: ['madre', 'mia'], comentario: true }, { p: ['que', 'desastre'], comentario: true },
].sort((a, b) => b.p.length - a.p.length);

/** divide en unidades: tramos de habla seguidos (hueco menor de `pausa` s) que acaban donde acaba la frase. `fuera[i]`: palabra ya quitada (corta la unidad).
 *  -> [{ a, b, ix }]: primera y última palabra y los índices de las palabras de la unidad */
function unidades(ws, pausa, fuera = null) {
  const out = []; let cur = [];
  const cierra = () => { if (cur.length) out.push({ a: cur[0], b: cur[cur.length - 1], ix: cur }); cur = []; };
  for (let i = 0; i < ws.length; i++) {
    if (fuera && fuera[i]) { cierra(); continue; }
    cur.push(i);
    let k = i + 1; while (fuera && k < ws.length && fuera[k]) k++;
    const sig = ws[k], hueco = sig ? sig.desde - ws[i].hasta : Infinity;
    const suelta = cur.length <= 2 && !FIN.test(ws[i].texto) && hueco < 1.3; // una o dos palabras sueltas («Parte»…) no hacen frase: siguen con la que viene
    if (!sig || k > i + 1 || (hueco >= pausa && !suelta) || (FIN.test(ws[i].texto) && hueco >= .4)) cierra();
  }
  return out;
}
/** las muletillas de corrección de una unidad: [{ a, b }] (índices de palabra, incluidos) */
function buscarCues(ws, N, u) {
  const out = [];
  for (let i = u.a; i <= u.b;) {
    let hallada = null;
    for (const c of CUES) {
      if (i + c.p.length - 1 > u.b || !c.p.every((t, k) => N[i + k] === t)) continue;
      const alPrincipio = i === u.a || COMA.test(ws[i - 1].texto);
      if (c.solo && !alPrincipio) continue;
      if (c.exacto && !(i + c.p.length - 1 === u.b)) continue;
      hallada = { a: i, b: i + c.p.length - 1, ...(c.comentario ? { comentario: true } : {}) }; break;
    }
    if (hallada) { out.push(hallada); i = hallada.b + 1; } else i++;
  }
  return out;
}
/** las palabras que cuentan para reconocer un arranque: sin muletillas ni artículos al principio */
const clave = (N, ix) => { const r = ix.filter(i => N[i] && !RELLENO.has(N[i])).map(i => N[i]); while (r.length > 2 && TRIVIAL.has(r[0])) r.shift(); return r; };

/** frases de una lista de palabras: las cortan los puntos finales (. ? ! …) y las pausas de `pausaLarga` s (Whisper parte a menudo una frase en una pausa corta). -> [{ a, b }] (índices de palabra) */
function frases(ws, pausaLarga) {
  const out = []; let a = 0;
  for (let i = 0; i < ws.length; i++) {
    const sig = ws[i + 1];
    if (!sig || FIN.test(ws[i].texto) || sig.desde - ws[i].hasta >= pausaLarga) { out.push({ a, b: i }); a = i + 1; }
  }
  return out;
}
/** (P.3b) Desmarca las frases completas (5 palabras o más, acabadas en punto, sin puntos suspensivos) que `mo` marcó como «arranque repetido» y que nadie vuelve a decir
 *  después (en `ventana` s): solo se quita el intento anterior de algo que se repite. Una cola corta («Que curar.») pegada a una frase protegida se queda con ella. */
const ARRANQUE = /^arranque repetido/;
function protegerFrasesEnteras(ws, N, mo, pausa, ventana) {
  const fr = frases(ws, 2.5), rango = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; }, kc = f => clave(N, rango(f.a, f.b));
  let previa = null;
  for (let q = 0; q < fr.length; q++) {
    const f = fr[q], marcadas = rango(f.a, f.b).filter(i => ARRANQUE.test(mo[i]));
    if (!marcadas.length) { previa = null; continue; }
    const n = f.b - f.a + 1, ultima = ws[f.b].texto;
    let entera = n >= 5 && FIN.test(ultima) && !PUNTOS.test(ultima) && marcadas.length === n;
    if (entera) {
      const k = kc(f).slice(0, 2);
      if (k.length >= 2 && !(TRIVIAL.has(k[0]) && TRIVIAL.has(k[1]))) {
        for (let r = q + 1; r < fr.length && entera; r++) {
          if (ws[fr[r].a].desde - ws[f.b].hasta > ventana) break;
          const B = kc(fr[r]).slice(0, 7);
          for (let p = 0; p + 1 < B.length; p++) if (B[p] === k[0] && B[p + 1] === k[1]) { entera = false; break; }
        }
      }
    }
    const cola = !entera && previa && n <= 3 && marcadas.length === n && FIN.test(ultima) && !PUNTOS.test(ultima) && ws[f.a].desde - ws[previa.b].hasta < pausa;
    if (entera || cola) { for (const i of marcadas) mo[i] = ''; previa = f; } else previa = null;
  }
}

/** Las tomas falsas de una lista de palabras [{ texto, desde, hasta }] (sin las dudosas). Opciones: `pausa` (s para separar frases, 0,8), `ventana` (s hacia atrás en
 *  que se busca el arranque repetido, 45), `duracion` (largo del archivo, para no pasarse al final).
 *  -> { tramos: [{ desde, hasta, accion: 'quedarse' | 'quitar', motivo, texto, palabras }], tomas: nº de tramos a quitar, quitar: segundos, quedan: segundos } */
function detectarTomas(palabras, { pausa = .8, ventana = 45, duracion = 0 } = {}) {
  const ws = (palabras || []).filter(w => w && Number.isFinite(+w.desde) && Number.isFinite(+w.hasta)).map(w => ({ texto: String(w.texto), desde: +w.desde, hasta: +w.hasta }));
  if (!ws.length) return { tramos: [], tomas: 0, quitar: 0, quedan: 0 };
  const N = ws.map(w => norm(w.texto)), mo = new Array(ws.length).fill('');
  const quita = (a, b, motivo) => { for (let i = Math.max(0, a); i <= b && i < ws.length; i++) if (!mo[i]) mo[i] = motivo; };

  // 1) muletillas de corrección y lo que corrigen
  const us0 = unidades(ws, pausa);
  for (let ui = 0; ui < us0.length; ui++) {
    const u = us0[ui];
    for (const c of buscarCues(ws, N, u)) {
      if (c.comentario) { // un comentario a cámara fuera de guion: sale él solo (y el «tío»/«nada» que lo acompaña)
        let a = c.a, b = c.b; while (a > u.a && SUELTAS.has(N[a - 1])) a--; while (b < u.b && SUELTAS.has(N[b + 1])) b++;
        quita(a, b, 'comentario fuera de guion'); continue;
      }
      // lo que se dice justo después de la muletilla (aunque caiga en la frase siguiente): sus dos primeras palabras con contenido
      const despues = []; for (let k = c.b + 1; k < ws.length && despues.length < 8 && ws[k].desde - ws[c.b].hasta < 5; k++) despues.push(k);
      const sig = clave(N, despues).slice(0, 2);
      let desde = -1;
      if (sig.length) { // la última vez, antes de la muletilla (en esta frase o la anterior), que se dijo eso mismo
        const limite = ui > 0 && ws[u.a].desde - ws[us0[ui - 1].b].hasta < 6 ? us0[ui - 1].a : u.a;
        for (let p = c.a - 1; p >= limite; p--) if (N[p] === sig[0] && (sig.length < 2 || N[p + 1] === sig[1] || p + 1 >= c.a)) { desde = p; break; }
        // sin la misma frase: lo corregido es una palabra («de habilidad, digo, de movilidad»); se vuelve a la última vez que se dijo la primera palabra, si fue hace poco
        if (desde < 0) for (let p = c.a - 1; p >= Math.max(limite, c.a - 4); p--) if (N[p] === sig[0]) { desde = p; break; }
      }
      if (desde < 0 && c.b === u.b && c.a > u.a) desde = u.a; // la frase acaba en la muletilla: se abandonó
      if (desde < 0 && c.a === u.a && ui > 0 && ws[u.a].desde - ws[us0[ui - 1].b].hasta < 3 && us0[ui - 1].b - us0[ui - 1].a < 6) desde = us0[ui - 1].a; // la muletilla tras un trozo corto
      quita(desde >= 0 ? desde : c.a, c.b, 'corrección');
    }
  }

  // 1b) palabra empezada y corregida seguida («dinamo, dinamómetro»): se quita la primera
  for (let i = 0; i + 1 < ws.length; i++) if (!mo[i] && N[i].length >= 4 && N[i + 1].length > N[i].length && N[i + 1].startsWith(N[i]) && ws[i + 1].desde - ws[i].hasta < .8) mo[i] = 'palabra corregida';

  // 2) arranque repetido entre frases: la de después empieza igual que una de antes -> se queda la última y se quita lo anterior
  const us = unidades(ws, pausa, mo.map(Boolean));
  for (let j = 1; j < us.length; j++) {
    const B = clave(N, us[j].ix).slice(0, 7); if (B.length < 2) continue;
    for (let i = j - 1; i >= 0 && j - i <= 8; i--) {
      if (ws[us[j].a].desde - ws[us[i].b].hasta > ventana) break;
      const k = clave(N, us[i].ix).slice(0, 2); if (k.length < 2 || (TRIVIAL.has(k[0]) && TRIVIAL.has(k[1]))) continue;
      let hay = false; for (let p = 0; p + 1 < B.length; p++) if (B[p] === k[0] && B[p + 1] === k[1]) { hay = true; break; }
      if (!hay) continue;
      // lo que hay entre el primer arranque y el último se quita, salvo una frase entera (8 palabras o más y acabada) que no es parte del intento
      for (let m = i; m < j; m++) {
        const ix = us[m].ix, entera = m > i && ix.length >= 8 && FIN.test(ws[us[m].b].texto);
        if (!entera) for (const x of ix) if (!mo[x]) mo[x] = 'arranque repetido (se queda el último)';
      }
      break;
    }
  }

  // 2b) (P.3b) una frase completa que nadie vuelve a decir no es una toma falsa: se queda. Solo se quita el intento anterior de algo que se repite.
  protegerFrasesEnteras(ws, N, mo, pausa, ventana);

  // 3) frases cortadas y muletillas sueltas, sobre lo que queda
  const fin = unidades(ws, pausa, mo.map(Boolean));
  for (let ui = 0; ui < fin.length; ui++) {
    const u = fin[ui], n = u.ix.length, ultima = ws[u.b].texto, sig = fin[ui + 1];
    if (n <= 3 && u.ix.every(i => SUELTAS.has(N[i]) || !N[i])) { for (const x of u.ix) if (!mo[x]) mo[x] = 'muletilla'; continue; }
    if (!sig) continue;
    const hueco = ws[sig.a].desde - ws[u.b].hasta;
    // (P.3b) solo es un intento si lo retoma lo que viene (comparte una palabra con contenido) o es un arranque diminuto en puntos suspensivos; «Una hora y… cuarenta y ocho minutos» es la misma frase con una pausa
    const retoma = u.ix.some(i => N[i].length >= 4 && !FLOJAS.has(N[i]) && sig.ix.slice(0, 12).some(j => N[j] === N[i]));
    if ((PUNTOS.test(ultima) && n <= 8 && (n <= 4 || retoma)) || (n <= 5 && FLOJAS.has(N[u.b]) && hueco >= 1 && !FIN.test(ultima) && retoma)) for (const x of u.ix) if (!mo[x]) mo[x] = 'frase cortada';
  }

  // tramos: palabras seguidas con el mismo estado; el corte cae entre palabras, a lo sumo 0,15 s de la que se queda (el silencio de en medio va con lo que se quita)
  const tope = duracion > 0 ? duracion : Infinity, tramos = [];
  for (let a = 0; a < ws.length;) {
    let b = a; while (b + 1 < ws.length && mo[b + 1] === mo[a]) b++;
    tramos.push({ a, b, motivo: mo[a] });
    a = b + 1;
  }
  const fronteras = tramos.map((t, k) => {
    const prev = tramos[k - 1];
    if (!prev) return Math.max(0, ws[t.a].desde - .15);
    const hueco = Math.max(0, ws[t.a].desde - ws[prev.b].hasta), pad = Math.min(.15, hueco / 2);
    return !t.motivo ? ws[t.a].desde - pad : prev.motivo ? ws[prev.b].hasta + hueco / 2 : ws[prev.b].hasta + pad; // el corte queda pegado a lo que se queda: el silencio va con lo que se quita
  });
  const out = tramos.map((t, k) => {
    const desde = fronteras[k], hasta = k + 1 < tramos.length ? fronteras[k + 1] : Math.min(tope, ws[t.b].hasta + .15);
    return { desde: r3(desde), hasta: r3(Math.max(hasta, desde)), accion: t.motivo ? 'quitar' : 'quedarse', ...(t.motivo ? { motivo: t.motivo } : {}), texto: ws.slice(t.a, t.b + 1).map(w => w.texto).join(' '), palabras: t.b - t.a + 1 };
  });
  const seg = acc => r3(out.filter(t => t.accion === acc).reduce((s, t) => s + t.hasta - t.desde, 0));
  const tomas = out.filter((t, k) => t.accion === 'quitar' && !(k > 0 && out[k - 1].accion === 'quitar')).length; // un grupo de tramos a quitar seguidos es una toma
  return { tramos: out, tomas, quitar: seg('quitar'), quedan: seg('quedarse') };
}

/** Las palabras buenas de una transcripción cargada (sin las dudosas) y sus tomas. `r`: lo que devuelve `cargar` (r.frases con palabras). */
function detectarEnTranscripcion(r, opciones = {}) {
  const ws = [];
  for (const f of (r && r.frases) || []) if (!f.dudoso) for (const w of f.palabras || []) if (!w.dudoso) ws.push(w);
  ws.sort((a, b) => a.desde - b.desde);
  return detectarTomas(ws, { duracion: r && r.duracion ? (r.desde || 0) + r.duracion : 0, ...opciones });
}

/** Los trozos [desde, hasta] de [a, b] que se quedan, quitando los tramos «quitar» de `tramos` (el resultado de detectarTomas). Ignora trozos de menos de `min` s. */
function trozosQueSeQuedan(tramos, a, b, min = .1) {
  let out = [[a, b]];
  for (const t of tramos || []) {
    if (t.accion !== 'quitar' || t.hasta <= a || t.desde >= b) continue;
    out = out.flatMap(([x, y]) => (t.hasta <= x || t.desde >= y ? [[x, y]] : [[x, Math.min(y, t.desde)], [Math.max(x, t.hasta), y]].filter(([p, q]) => q - p > 1e-6)));
  }
  return out.filter(([x, y]) => y - x >= min).map(([x, y]) => [r3(x), r3(y)]);
}

module.exports = { trozosQueSeQuedan, detectarTomas, detectarEnTranscripcion, unidades, buscarCues, norm };
