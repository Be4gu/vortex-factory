'use strict';
/* Filtro de alucinaciones de Whisper (Fase P.2).
   Whisper, ante un silencio largo o un audio flojo, a veces «se atasca» y repite la misma frase decenas de veces (caso real: Recuperación 201, desde el
   4:40 hasta el final), o inventa texto donde no hay voz. Aquí se detecta sobre las palabras con su tiempo y se MARCA como `dudoso` (no se borra):
   subtítulos y shorts lo saltan, y la app y el conector pueden enseñarlo. Se aplica AL LEER (anotar), así que no cambia el formato guardado ni
   invalida las transcripciones hechas.
   Reglas (cada palabra marcada lleva su motivo):
   - «bucle»: la misma secuencia de 2 a 12 palabras repetida seguida 3 veces o más (1 palabra: 6 o más; 2 o 3 palabras: 4 o más, porque un tartamudeo de verdad también repite); se deja la primera vez.
   - «bucle»: zonas donde casi todo son tríos de palabras ya dichos hace poco (el bucle con variaciones, como el de 201).
   - «tiempos imposibles»: ocho palabras o más en menos de 0,08 s cada una (el DTW de Whisper las apila en un instante).
   - «más texto que voz»: un tramo de voz de pocos segundos con más de 9 palabras por segundo.
   - «sin voz»: texto cuyo instante cae lejos de todo tramo de voz detectado por el VAD.
   - «frase de relleno»: los créditos que Whisper inventa («Subtítulos por la comunidad de Amara.org»).
   Sin dependencias. */

const norm = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const r3 = v => Math.round(v * 1000) / 1000;
const MAX_N = 12, VENTANA_TRIOS = 120, MIN_ZONA = 24;
const RELLENO = /amaraorg|subtitulosrealizadospor|subtitulospor|subtitulosdela|subtitledby/;

/** palabras = [{ texto, desde, hasta }] en orden. -> [{ i0, i1, motivo }] (índices incluidos, sin solaparse, ordenados) */
function detectar(palabras, { voz = null } = {}) {
  const n = palabras.length, N = palabras.map(w => norm(w.texto)), marca = new Array(n).fill('');
  const pon = (a, b, motivo) => { for (let k = a; k <= b && k < n; k++) if (!marca[k]) marca[k] = motivo; };

  // 1) bucle exacto: la misma secuencia repetida seguida
  for (let i = 0; i < n;) {
    let mejor = null;
    for (let m = 1; m <= MAX_N && i + 2 * m <= n; m++) {
      if (!N[i]) break;
      let c = 1;
      while (i + (c + 1) * m <= n) { let ok = true; for (let k = 0; k < m; k++) if (N[i + k] !== N[i + c * m + k]) { ok = false; break; } if (!ok) break; c++; }
      if (c >= (m === 1 ? 6 : m <= 3 ? 4 : 3) && (!mejor || (c - 1) * m > (mejor.c - 1) * mejor.m)) mejor = { m, c };
    }
    if (mejor) { pon(i + mejor.m, i + mejor.c * mejor.m - 1, 'bucle'); i += mejor.c * mejor.m; } else i++;
  }

  // 2) bucle con variaciones: tríos de palabras ya dichos hace poco, sostenido
  const visto = new Map(), rep = new Array(n).fill(false);
  for (let i = 0; i + 2 < n; i++) {
    if (!N[i] || !N[i + 1] || !N[i + 2]) continue;
    const k = N[i] + '|' + N[i + 1] + '|' + N[i + 2], p = visto.get(k);
    if (p !== undefined && i - p >= 3 && i - p <= VENTANA_TRIOS) { rep[i] = true; rep[i + 1] = true; rep[i + 2] = true; }
    visto.set(k, i);
  }
  for (let i = 0; i < n;) {
    if (!rep[i]) { i++; continue; }
    let j = i, fin = i, hay = 0;
    for (let k = i; k < n && k - fin <= 2; k++) if (rep[k]) { fin = k; hay++; }
    j = fin;
    if (hay >= MIN_ZONA && hay / (j - i + 1) >= .7) pon(i, j, 'bucle');
    i = j + 1;
  }

  // 3) tiempos imposibles: demasiadas palabras en un instante
  for (let i = 0; i + 7 < n; i++) {
    const dur = palabras[i + 7].hasta - palabras[i].desde;
    if (dur < .08 * 8 && Number.isFinite(dur)) pon(i, i + 7, 'tiempos imposibles');
  }

  // 4) la voz detectada (VAD): más texto que voz, y texto donde no hay voz
  const vs = (Array.isArray(voz) ? voz : []).map(r => (Array.isArray(r) ? [+r[0], +r[1]] : [+(r && r.desde), +(r && r.hasta)])).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((a, b) => a[0] - b[0]);
  if (vs.length) {
    const uni = []; for (const [a, b] of vs) { const u = uni[uni.length - 1]; if (u && a - u[1] < .3) u[1] = Math.max(u[1], b); else uni.push([a, b]); }
    const dentro = new Array(n).fill(-2);
    palabras.forEach((w, k) => {
      const m = (w.desde + w.hasta) / 2; let q = -1;
      for (let u = 0; u < uni.length; u++) if (m >= uni[u][0] - .25 && m <= uni[u][1] + .25) { q = u; break; }
      dentro[k] = q;
    });
    const por = new Map(); dentro.forEach((q, k) => { if (q >= 0) { if (!por.has(q)) por.set(q, []); por.get(q).push(k); } });
    for (const [q, ks] of por) { const d = uni[q][1] - uni[q][0]; if (ks.length >= 10 && ks.length / Math.max(d, .3) > 9) pon(ks[0], ks[ks.length - 1], 'más texto que voz'); }
    for (let k = 0; k < n;) { // tres palabras seguidas o más sin voz
      if (dentro[k] !== -1) { k++; continue; }
      let j = k; while (j + 1 < n && dentro[j + 1] === -1) j++;
      if (j - k + 1 >= 3) pon(k, j, 'sin voz');
      k = j + 1;
    }
  }

  // 5) créditos inventados
  for (let k = 0; k < n; k++) if (N[k] && RELLENO.test(N.slice(k, k + 4).join(''))) pon(k, Math.min(n - 1, k + 3), 'frase de relleno');

  const out = [];
  for (let k = 0; k < n; k++) {
    if (!marca[k]) continue;
    const u = out[out.length - 1];
    if (u && u.i1 === k - 1 && u.motivo === marca[k]) u.i1 = k; else out.push({ i0: k, i1: k, motivo: marca[k] });
  }
  return out;
}

/** Anota una transcripción cargada (la que devuelve `cargar` o Whisper): marca `dudoso` (el motivo) en las palabras y en las frases, trocea las frases
 *  que mezclan palabras buenas y dudosas, y deja `r.dudosos` = [{ desde, hasta, motivo, palabras, texto }]. Idempotente. Modifica y devuelve `r`. */
function anotar(r) {
  if (!r || !Array.isArray(r.frases) || r.alucinaciones) return r;
  const planas = [];
  for (const f of r.frases) for (const w of f.palabras || []) if (Number.isFinite(+w.desde) && Number.isFinite(+w.hasta)) planas.push(w);
  const hay = detectar(planas, { voz: r.voz });
  r.alucinaciones = true;
  if (!hay.length) { r.dudosos = []; return r; }
  const motivoDe = new Map(); // palabra (objeto) -> motivo
  for (const h of hay) for (let k = h.i0; k <= h.i1; k++) motivoDe.set(planas[k], h.motivo);
  const frases = [];
  for (const f of r.frases) {
    const ws = f.palabras || [];
    if (!ws.some(w => motivoDe.has(w))) { frases.push(f); continue; }
    if (!ws.length) { frases.push(f); continue; }
    for (let a = 0; a < ws.length;) { // trozos seguidos de palabras con el mismo estado
      const mo = motivoDe.get(ws[a]) || ''; let b = a; while (b + 1 < ws.length && (motivoDe.get(ws[b + 1]) || '') === mo) b++;
      const g = ws.slice(a, b + 1);
      for (const w of g) if (mo) w.dudoso = mo;
      frases.push({ ...f, desde: r3(g[0].desde), hasta: r3(Math.max(g[g.length - 1].hasta, g[0].desde)), texto: g.map(w => w.texto).join(' '), palabras: g, ...(mo ? { dudoso: mo } : {}) });
      a = b + 1;
    }
  }
  r.frases = frases;
  r.dudosos = hay.map(h => { const g = planas.slice(h.i0, h.i1 + 1); return { desde: r3(g[0].desde), hasta: r3(g[g.length - 1].hasta), motivo: h.motivo, palabras: g.length, texto: g.map(w => w.texto).join(' ').slice(0, 160) }; });
  return r;
}

/** ¿está la palabra (o la frase) marcada como dudosa? */
const esDudoso = x => !!(x && x.dudoso);

module.exports = { detectar, anotar, esDudoso, norm };
