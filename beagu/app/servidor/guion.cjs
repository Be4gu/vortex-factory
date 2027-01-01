'use strict';
/* Guion de montaje con ganchos (el «montador»): Claude propone tramos con frases de verdad y aquí se convierten en segundos exactos y se revisan.
   Un guion tiene hasta tres ganchos (los primeros segundos del vídeo: el usuario elige uno) y bloques. Cada tramo:
     { clip: '172', frase: 'Ya han pasado … en la montañita' } | { clip, de, a } | { plano: '173@180' }   + encima, rotulo, efecto, transicion, nota, entero
   Con `frase` se busca en la transcripción («…» = todo lo que haya entre el principio y el final) y se quitan las tomas falsas y los silencios largos. */
const path = require('node:path');
const B = require('./brutos.cjs'), TOM = require('./tomas.cjs'), VOZ = require('./voz.cjs');
const { r2, TIPOS, HABLA } = B;

const EFECTOS = { acercar: 'Acercamiento lento', alejar: 'Alejamiento lento', golpe: 'Acercamiento en el corte' };
const TRANSICIONES = { corte: 'Corte seco', fundido: 'Fundido', negro: 'Fundido a negro', destello: 'Destello', zoom: 'Zoom', latigazo: 'Latigazo', empuje: 'Empuje', barrido: 'Barrido', circulo: 'Círculo' }; // las mismas que en Motion; en DaVinci, servidor/davinci.cjs
const MARGEN = [.12, .18]; // lo que se deja antes de la primera palabra y después de la última
const PAUSA = .9;
const s1 = t => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',');
const mmss = t => { const n = Math.max(0, Math.round(t)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const tokens = t => String(t || '').split(/\s+/).map(TOM.norm).filter(Boolean);

/** dónde se dice `q` (palabras normalizadas) en `ws`: { i, j, nota } de la mejor coincidencia (tolera alguna palabra de más o de menos); con `cerca` (s) gana la más próxima y, si no, la última (la buena suele ser la última toma) */
function buscar(ws, q, { cerca = null, desde = 0 } = {}) {
  let best = null;
  for (let i = desde; i < ws.length; i++) {
    if (ws[i].n !== q[0] && !(q.length > 3 && ws[i].n === q[1])) continue;
    let k = ws[i].n === q[0] ? 1 : 2, ok = 1, j = i;
    for (let x = i + 1; x < ws.length && k < q.length && x - j <= 3; x++) { const s = q.indexOf(ws[x].n, k); if (s >= 0 && s - k <= 2) { ok++; k = s + 1; j = x; } }
    const nota = ok / q.length; if (nota < .75) continue;
    const d = cerca === null ? -i : Math.abs(ws[i].desde - cerca);
    if (!best || nota > best.nota + .01 || (nota > best.nota - .01 && d < best.d)) best = { i, j, nota, d };
  }
  return best;
}
/** una frase (con «…» en medio, si se quiere) -> { i, j } de sus palabras, o null */
function buscarFrase(palabras, frase, cerca = null) {
  const ws = palabras.map(w => ({ ...w, n: TOM.norm(w.texto) })), partes = String(frase).split(/…|\.\.\./).map(tokens).filter(p => p.length);
  if (!partes.length) return null;
  const a = buscar(ws, partes[0], { cerca }); if (!a || partes.length === 1) return a && { i: a.i, j: a.j };
  const b = buscar(ws, partes[partes.length - 1], { desde: a.j + 1, cerca: ws[a.j].hasta }); return b && { i: a.i, j: b.j };
}

/** Pasa un tramo de la propuesta a segundos. `ficha`: la de brutos.leer; `txDe(nombre)`: su transcripción. -> { tramo } o { error } */
function resolverTramo(x, ficha, txDe, { apoyo = false } = {}) {
  if (typeof x === 'string') x = { plano: x };
  if (!x || typeof x !== 'object') return { error: 'no es un tramo' };
  const plano = x.plano ? ficha.planos.find(p => p.id === String(x.plano)) : null;
  if (x.plano && !plano) return { error: `no existe el plano «${x.plano}»` };
  const c = plano ? ficha.clips.find(k => k.nombre === plano.clip) : ficha.clips.find(k => k.corto === String(x.clip) || k.nombre === String(x.clip) || k.nombre.replace(/\.[^.]+$/, '') === String(x.clip));
  if (!c) return { error: `no existe el clip «${x.clip === undefined ? '' : x.clip}»` };
  const tx = txDe(c.nombre), avisos = [], num = v => (v !== undefined && v !== null && v !== '' && Number.isFinite(+v) ? +v : null);
  if (plano && plano.elegido && !plano.acorta) x = { plano: plano.id, de: plano.de, a: plano.a }; // un trozo elegido sale entero, se pida como se pida
  let de = num(x.de), a = num(x.a), trozos = null, texto = '';
  if (x.frase) {
    if (!tx) return { error: `el clip ${c.corto} no está transcrito: no se puede buscar «${x.frase}»` };
    const W = tx.palabras, m = buscarFrase(W, x.frase, de !== null ? de : plano ? plano.de : null);
    if (!m) return { error: `no encuentro «${x.frase}» en el clip ${c.corto}: copia la frase tal como sale en leer_brutos` };
    const todas = W.slice(m.i, m.j + 1), malas = w => tx.tomas.some(t => (w.desde + w.hasta) / 2 >= t.desde && (w.desde + w.hasta) / 2 <= t.hasta);
    let ws = todas.filter(w => x.entero || !malas(w));
    if (ws.length < todas.length * .3) { ws = todas; if (todas.length > 2) avisos.push('es una toma que luego repites: mira si la buena es la siguiente'); }
    const g = []; for (const w of ws) { const u = g[g.length - 1]; if (u && (x.entero || w.desde - u[1] < PAUSA)) u[1] = Math.max(u[1], w.hasta); else g.push([w.desde, w.hasta]); }
    const antes = W[m.i - 1], despues = W[m.j + 1];
    trozos = g.map(([p, q], k) => [k ? p - MARGEN[0] : Math.max(antes ? Math.min(antes.hasta, p) : 0, p - MARGEN[0]), k < g.length - 1 ? q + MARGEN[1] : Math.min(despues ? Math.max(despues.desde, q) : c.dur, q + MARGEN[1])].map(r2));
    if (tx.oida) { const z = VOZ.afina(trozos, W, tx.oida); trozos = z.trozos; avisos.push(...VOZ.avisosDe(z.pegado)); } // cada corte, en un silencio
    texto = ws.map(w => String(w.texto).trim()).join(' ');
  } else {
    if (de === null) de = plano ? (plano.mejor !== undefined && !x.entero ? plano.mejor : plano.de) : null;
    if (de === null) return { error: `al tramo del clip ${c.corto} le falta «frase» o «de»/«a»` };
    const seg = num(x.seg) || (apoyo ? 4 : null);
    if (a === null) a = seg ? de + seg : plano ? plano.a : null;
    if (a === null) return { error: `al tramo del clip ${c.corto} le falta «a» (o «seg»)` };
    de = Math.max(0, de); a = Math.min(c.dur, a); if (!(a - de >= .3)) return { error: `el tramo ${s1(de)}–${s1(a)} del clip ${c.corto} no vale (el clip dura ${s1(c.dur)} s)` };
    trozos = [[r2(de), r2(a)]];
    if (tx && !apoyo) texto = tx.palabras.filter(w => (w.desde + w.hasta) / 2 >= de && (w.desde + w.hasta) / 2 <= a).map(w => String(w.texto).trim()).join(' ');
  }
  de = trozos[0][0]; a = trozos[trozos.length - 1][1];
  if (tx && !apoyo && tx.privado.some(p => trozos.some(([p0, p1]) => p.desde < p1 && p.hasta > p0))) avisos.push('ojo: puede ser algo privado (mira la ficha)');
  const dur = r2(trozos.reduce((s, [p, q]) => s + q - p, 0));
  return { tramo: { clip: c.nombre, corto: c.corto, de, a, trozos, dur, texto, ...(texto ? { habla: true } : {}), ...(plano && plano.elegido && !plano.acorta ? { elegido: true } : {}) }, avisos };
}

const SALUDO = /^(hola|buenas|buenos dias|que tal|bienvenid\w*|muy buenas)\b/;
/** cuánto dura el tramo más largo sin que cambie la imagen: { seg, en } (segundos del montaje). Quitar una pausa en el mismo plano no la cambia, salvo con «golpe» */
function sinCambio(tramos, hasta = Infinity) {
  const cortes = [0]; let t = 0, ant = null;
  for (const x of tramos) {
    if (!ant || ant.clip !== x.clip || Math.abs(x.de - ant.a) > 10 || x.efecto === 'golpe') cortes.push(t);
    if (x.efecto === 'golpe') { let u = t; for (const [p, q] of x.trozos) { cortes.push(u); u += q - p; } }
    ant = x;
    for (const e of x.encima || []) cortes.push(t + e.en, t + e.en + e.dur);
    t += x.dur;
  }
  const fin = Math.min(t, hasta), L = [...new Set(cortes.filter(c => c < fin).concat(fin).map(r2))].sort((p, q) => p - q); let best = { seg: 0, en: 0 };
  for (let i = 1; i < L.length; i++) if (L[i] - L[i - 1] > best.seg) best = { seg: r2(L[i] - L[i - 1]), en: L[i - 1] };
  return best;
}
/** Avisos de un gancho: lo que en los vídeos del canal ha hecho que la gente se vaya en los primeros 30 s */
function revisarGancho(g) {
  const av = [], n = TOM.norm, texto = g.tramos.map(t => t.texto).join(' ');
  if (g.dur > 30) av.push(`Dura ${Math.round(g.dur)} s: intenta que lo que está en juego y el lugar quepan en 20–25 s.`);
  if (g.dur < 6) av.push(`Dura ${s1(g.dur)} s: quizá no da tiempo a entender qué está en juego.`);
  const s = sinCambio(g.tramos); if (s.seg > 5) av.push(`Entre ${mmss(s.en)} y ${mmss(s.en + s.seg)} no cambia la imagen (${Math.round(s.seg)} s). Pon un recurso encima: en un buen arranque cambia cada 2 o 3 s.`);
  if (SALUDO.test(texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim())) av.push('Empieza saludando: mejor entrar directo con la frase que engancha.');
  if (!texto && !g.tramos.some(t => t.rotulo)) av.push('No se dice ni se lee nada: sin una frase o un rótulo no se sabe de qué va.');
  const v = new Set(); for (const t of g.tramos) { const k = n(t.texto); if (k && v.has(k)) { av.push(`Repite «${t.texto.slice(0, 50)}».`); break; } v.add(k); }
  return av;
}
/** recursos sin voz que pegan con un tramo: los del mismo clip o los más cercanos en el tiempo, los favoritos primero */
function apoyosPara(t, ficha, usados, n = 2) {
  const orden = ficha.clips.map(c => c.nombre), i = orden.indexOf(t.clip);
  return ficha.planos.filter(p => !p.fuera && !HABLA.has(p.tipo) && p.tipo !== 'sinhablar' && p.a - p.de >= 3 && !usados.has(p.id))
    .map(p => ({ p, d: Math.abs(orden.indexOf(p.clip) - i) - (p.fav ? 3 : 0) })).sort((x, y) => x.d - y.d).slice(0, n).map(x => x.p);
}

/** segundos de un trozo elegido que se ven en unos tramos (también encima de otro) */
function seVe(p, tramos) {
  const l = tramos.flatMap(t => [...t.trozos.map(([de, a]) => ({ clip: t.clip, de, a })), ...(t.encima || []).map(e => ({ clip: e.clip, de: e.de, a: e.de + e.dur }))]).filter(u => u.clip === p.clip && u.a > p.de && u.de < p.a).map(u => [Math.max(u.de, p.de), Math.min(u.a, p.a)]).sort((x, y) => x[0] - y[0]);
  let s = 0, hasta = p.de; for (const [de, a] of l) { if (a <= hasta) continue; s += a - Math.max(de, hasta); hasta = a; } return s;
}
/** ¿sale? Entero (con un respiro de redondeo) o, si se puede acortar, al menos dos segundos */
const sale = (p, tramos) => seVe(p, tramos) >= (p.acorta ? Math.min(2, .4 * (p.a - p.de)) : p.a - p.de - .35);
/** Los trozos elegidos salen siempre: los que no están en los bloques ni en todos los ganchos se ponen en los bloques, donde les toca por cuándo se grabaron.
 *  Si Claude ha usado solo una parte, ese tramo pasa a ser el trozo entero, con su rótulo y su transición. Cambia `bloques` */
function ponElegidos(ficha, txDe, ganchos, bloques) {
  if (!bloques.length) return; const orden = new Map(ficha.clips.map((c, i) => [c.nombre, i])), B2 = bloques.flatMap(b => b.tramos);
  for (const p of ficha.planos.filter(q => q.elegido)) {
    if (sale(p, B2) || (ganchos.length && ganchos.every(g => sale(p, [...g.tramos, ...B2])))) continue;
    const r = resolverTramo({ plano: p.id }, ficha, txDe); if (r.error) continue;
    const nuevo = { ...r.tramo, ...(r.avisos.length ? { avisos: r.avisos } : {}), pide: { plano: p.id } }, pisa = t => t.clip === p.clip && Math.min(t.a, p.a) - Math.max(t.de, p.de) > .5 * Math.min(t.dur, p.a - p.de);
    let puesto = false; for (const b of bloques) b.tramos = b.tramos.flatMap(t => {
      if (!pisa(t)) return [t]; if (puesto) return []; puesto = true; const mueve = t.de - nuevo.de, { clip: _c, frase: _f, de: _d, a: _a, seg: _s, plano: _p, ...pide } = t.pide || {};
      const encima = (t.encima || []).map(e => ({ ...e, en: r2(e.en + mueve) })).filter(e => e.en >= 0 && e.en + e.dur <= nuevo.dur + .01);
      return [{ ...nuevo, ...Object.fromEntries(['rotulo', 'nota', 'efecto', 'transicion', 'fuera'].filter(k => t[k]).map(k => [k, t[k]])), ...(encima.length ? { encima } : {}), pide: { ...pide, plano: p.id } }];
    });
    if (!puesto) { // detrás del último tramo grabado antes que él
      const antes = t => orden.get(t.clip) < orden.get(p.clip) || (t.clip === p.clip && t.de <= p.de); let k = 0, j = 0; bloques.forEach((b, i) => b.tramos.forEach((t, n) => { if (antes(t)) { k = i; j = n + 1; } })); bloques[k].tramos.splice(j, 0, { ...nuevo, puesto: true });
    }
    B2.splice(0, B2.length, ...bloques.flatMap(b => b.tramos));
  }
}
/** Convierte la propuesta de Claude en un guion con segundos. -> { guion, errores: [texto] } (con errores no se guarda nada) */
function resolver(app, id, propuesta, { version } = {}) {
  const ficha = B.leer(app, id, { version }), errores = [], cache = new Map();
  const txDe = nombre => { if (!cache.has(nombre)) cache.set(nombre, B.transcripcion(app, path.join(ficha.carpeta, nombre), version)); return cache.get(nombre); };
  const lista = v => (Array.isArray(v) ? v : v ? [v] : []), txt = (v, n) => String(v == null ? '' : v).trim().slice(0, n), usados = new Set();
  const hacer = (tramos, donde, ant = null) => lista(tramos).slice(0, 200).map((x, k) => {
    const r = resolverTramo(x, ficha, txDe); if (r.error) { errores.push(`${donde}, tramo ${k + 1}: ${r.error}.`); return null; }
    const t = r.tramo, av = r.avisos; let en = 0; const p0 = t.trozos[0];
    if (ant && ant.clip === t.clip && p0[0] < ant.a && p0[0] > ant.de && p0[1] > ant.a + .3) { t.dur = r2(t.dur - (ant.a - p0[0])); t.de = p0[0] = ant.a; } // sigue al anterior: que no se repita sonido
    ant = t;
    t.encima = lista(x.encima).slice(0, 12).map(e => {
      const q = resolverTramo(e, ficha, txDe, { apoyo: true }); if (q.error) { errores.push(`${donde}, tramo ${k + 1}, encima: ${q.error}.`); return null; }
      const pedido = e && e.en !== undefined && Number.isFinite(+e.en) ? Math.max(0, +e.en) : en, dur = r2(Math.min(q.tramo.dur, t.dur - pedido));
      if (!(dur >= .4)) { av.push(`el recurso ${q.tramo.corto} ${mmss(q.tramo.de)} no cabe y se ha quitado`); return null; }
      en = pedido + dur; return { clip: q.tramo.clip, corto: q.tramo.corto, de: q.tramo.de, a: r2(q.tramo.de + dur), dur, en: r2(pedido), ...(e && (e.efecto === 'acercar' || e.efecto === 'alejar') ? { efecto: e.efecto } : {}) };
    }).filter(Boolean);
    for (const e of [t, ...t.encima]) for (const p of ficha.planos) if (p.clip === e.clip && Math.min(p.a, e.a) - Math.max(p.de, e.de) > .5) usados.add(p.id);
    if (!t.encima.length) delete t.encima;
    if (txt(x.rotulo, 120)) t.rotulo = txt(x.rotulo, 120); if (txt(x.nota, 300)) t.nota = txt(x.nota, 300);
    if (EFECTOS[x.efecto]) t.efecto = x.efecto; if (TRANSICIONES[x.transicion] && x.transicion !== 'corte') t.transicion = x.transicion;
    if (av.length) t.avisos = av; if (x.fuera === true) t.fuera = true;
    t.pide = typeof x === 'string' ? { plano: x } : { ...x, fuera: undefined }; return t; // tal como se pidió, para poder cambiar solo una parte del guion
  }).filter(Boolean);
  const p = propuesta && typeof propuesta === 'object' ? propuesta : {}, suma = l => r2(l.reduce((s, t) => s + t.dur, 0));
  const ganchos = lista(p.ganchos).slice(0, 3).map((g, k) => { const L = 'ABC'[k], tramos = hacer(g && g.tramos, `Gancho ${L}`); if (!tramos.length) errores.push(`Gancho ${L}: no tiene ningún tramo.`); const o = { id: L, titulo: txt(g && g.titulo, 90) || `Gancho ${L}`, porque: txt(g && g.porque, 400), tramos, dur: suma(tramos) }; return { ...o, avisos: revisarGancho(o) }; });
  const bloques = lista(p.bloques).slice(0, 60).map((b, k) => { const tramos = hacer(b && b.tramos, `Bloque ${k + 1}`); return { titulo: txt(b && b.titulo, 90) || `Bloque ${k + 1}`, ...(txt(b && b.nota, 400) ? { nota: txt(b.nota, 400) } : {}), tramos, dur: suma(tramos) }; });
  if (!errores.length) { ponElegidos(ficha, txDe, ganchos, bloques); for (const b of bloques) b.dur = suma(b.tramos); }
  if (!ganchos.length && !bloques.length) errores.push('El guion está vacío: pasa «ganchos» (hasta tres) y «bloques».');
  for (const b of bloques) for (const t of b.tramos) { // planos larguísimos sin nada encima. Los de 25–60 s no: en sus vídeos no pierden más gente (servidor/revisar.cjs)
    if (t.dur < 60) continue; const s = sinCambio([t]); if (s.seg <= 60) continue;
    const ap = apoyosPara(t, ficha, usados); (t.avisos = t.avisos || []).push(`${Math.round(s.seg)} s seguidos con la misma imagen${ap.length ? `: puedes tapar un trozo con ${ap.map(q => `${q.id} (${TIPOS[q.tipo].toLowerCase()})`).join(' o ')}` : ''}`);
  }
  const antes = B.leerJson(path.join(B.dirDe(app, id), 'guion.json')), dur = r2(bloques.reduce((s, b) => s + b.dur, 0) + Math.max(0, ...ganchos.map(g => g.dur)));
  return { errores, guion: { version: 1, titulo: txt(p.titulo, 120) || ficha.nombre, creado: new Date().toISOString(), ganchos, elegido: antes && antes.elegido && ganchos.some(g => g.id === antes.elegido) && JSON.stringify(antes.ganchos.map(g => g.tramos.map(t => t.trozos))) === JSON.stringify(ganchos.map(g => g.tramos.map(t => t.trozos))) ? antes.elegido : null, bloques, dur, ...(txt(p.notas, 2000) ? { notas: txt(p.notas, 2000) } : {}) } };
}
const archivo = (app, id) => path.join(B.dirDe(app, id), 'guion.json');
function guardar(app, id, propuesta, opc) { const r = resolver(app, id, propuesta, opc); if (!r.errores.length) B.escribir(archivo(app, id), r.guion); return r; }
/** El usuario elige gancho ('A' | 'B' | 'C' | null) o quita y pone tramos: { elegido?, quitar?: [{ bloque, tramo, fuera }] } -> el guion */
function editar(app, id, { elegido, quitar } = {}) {
  const g = B.leerJson(archivo(app, id)); if (!g) throw new Error('Todavía no hay guion de estos brutos.');
  if (elegido !== undefined) { if (elegido !== null && !g.ganchos.some(x => x.id === elegido)) throw new Error('Ese gancho no existe.'); g.elegido = elegido; }
  for (const q of Array.isArray(quitar) ? quitar : []) { const t = g.bloques[q.bloque] && g.bloques[q.bloque].tramos[q.tramo]; if (t) { if (q.fuera) t.fuera = true; else delete t.fuera; } }
  B.escribir(archivo(app, id), g); return g;
}
/** los tramos del vídeo en orden: el gancho elegido (o el primero) y los bloques, sin lo que el usuario ha quitado; con el título del bloque en el primero */
function enOrden(g) {
  const h = g.ganchos.find(x => x.id === g.elegido) || g.ganchos[0];
  return [...(h ? h.tramos.map((t, i) => ({ ...t, ...(i ? {} : { bloque: `Gancho · ${h.titulo}` }) })) : []), ...g.bloques.flatMap(b => b.tramos.filter(t => !t.fuera).map((t, i) => ({ ...t, ...(i ? {} : { bloque: b.titulo }) })))];
}

module.exports = { EFECTOS, TRANSICIONES, buscarFrase, resolverTramo, sale, sinCambio, revisarGancho, apoyosPara, resolver, guardar, editar, enOrden, archivo, mmss, s1 };
