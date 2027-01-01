import { clone, uid } from '../core/base.js';

/* ============================================================
   PISTAS DE VÍDEO Y AUDIO (como DaVinci), solo en el Lienzo libre
   doc.tracks = [{ id, kind: 'video' | 'audio', name, hidden?, locked?, muted? }]: primero las de vídeo (V1 = la de más abajo, Vn encima),
   después las de audio (A1…An). Cada capa (= clip) lleva `track` (el id de su pista). Un clip es la capa de siempre.
   Los clips de una misma pista no se solapan: lo garantiza la edición (overwriteSpan). Todo lo de este archivo es puro (sin DOM).
   ============================================================ */
const EPS = 1e-6, MINLEN = .1;

/** los textos, formas, stickers, imágenes, Fases, Tabla, subtítulos y vídeos van en pistas de vídeo; el audio, en las de audio */
const kindOf = L => (L.type === 'audio' ? 'audio' : 'video');
const isMedia = L => L.type === 'video' || L.type === 'audio';
const tracksOf = (doc, kind) => (Array.isArray(doc.tracks) ? doc.tracks.filter(t => t.kind === kind) : []);
const trackById = (doc, id) => (Array.isArray(doc.tracks) ? doc.tracks.find(t => t.id === id) || null : null);
/** número de la pista dentro de las de su tipo (V1 = 1, A1 = 1…) o 0 si no existe */
const ordinalOf = (doc, tr) => (tr ? tracksOf(doc, tr.kind).indexOf(tr) + 1 : 0);
const trackOf = (doc, L) => trackById(doc, L.track);
const clipsOn = (doc, id) => doc.layers.filter(L => L.track === id);
const sortTracks = doc => { doc.tracks = [...tracksOf(doc, 'video'), ...tracksOf(doc, 'audio')]; };

/** los nombres de serie (V1, A2…) se ajustan a su posición; los que ha puesto el usuario se respetan */
function renumber(doc) {
  for (const kind of ['video', 'audio']) tracksOf(doc, kind).forEach((t, i) => { if (/^[VA]\d+$/.test(t.name || '')) t.name = (kind === 'video' ? 'V' : 'A') + (i + 1); });
}
/** pista nueva de ese tipo en el lugar `ord` (1 = la primera de su tipo); por defecto, la última: Vn arriba del todo o An abajo del todo */
function addTrack(doc, kind, ord = Infinity) {
  if (!Array.isArray(doc.tracks)) doc.tracks = [];
  const same = tracksOf(doc, kind), t = { id: uid(), kind, name: (kind === 'video' ? 'V' : 'A') + (same.length + 1) };
  same.splice(Math.min(Math.max(0, ord - 1), same.length), 0, t);
  doc.tracks = kind === 'video' ? [...same, ...tracksOf(doc, 'audio')] : [...tracksOf(doc, 'video'), ...same];
  renumber(doc); return t;
}
/** la pista nº `ord` de ese tipo; si aún no hay tantas, se crean las que falten */
function ensureOrdinal(doc, kind, ord) {
  let same = tracksOf(doc, kind); while (same.length < ord) { addTrack(doc, kind); same = tracksOf(doc, kind); }
  return same[ord - 1];
}

/** deja el documento con pistas: las capas sin pista (proyectos de antes, `inbox/`, el conector, pruebas que ponen `doc.layers` a mano)
 *  reciben una pista propia, en el orden de dibujo de siempre (la de abajo va a V1). Las de audio, A1, A2…
 *  `min`: además, al menos V1 y A1 (el editor las enseña siempre). Devuelve si ha cambiado algo. */
function ensureTracks(doc, min = false) {
  if (!doc || !Array.isArray(doc.layers)) return false;
  let changed = false;
  if (!Array.isArray(doc.tracks)) { doc.tracks = []; changed = true; }
  const good = doc.tracks.filter(t => t && typeof t.id === 'string' && (t.kind === 'video' || t.kind === 'audio'));
  if (good.length !== doc.tracks.length) { doc.tracks = good; changed = true; }
  const byId = new Map(good.map(t => [t.id, t]));
  for (const L of doc.layers) {
    const t = byId.get(L.track); if (t && t.kind === kindOf(L)) continue;
    const nt = addTrack(doc, kindOf(L)); byId.set(nt.id, nt); L.track = nt.id; changed = true;
  }
  if (min) for (const k of ['video', 'audio']) if (!tracksOf(doc, k).length) { addTrack(doc, k); changed = true; }
  return changed;
}

/** capas en el orden en que se dibujan: por pista, de V1 a Vn (dentro de una pista no hay solapes). Sin pistas, el orden de la lista de siempre.
 *  Las capas de una pista oculta no se dibujan. */
function drawOrder(doc) {
  const ls = doc.layers;
  if (!Array.isArray(doc.tracks) || !doc.tracks.length) return ls;
  if (ls.some(L => !L.track)) ensureTracks(doc);
  const rank = new Map(), hide = new Set();
  tracksOf(doc, 'video').forEach((t, i) => { rank.set(t.id, i); if (t.hidden) hide.add(t.id); });
  const vis = hide.size ? ls.filter(L => !hide.has(L.track)) : ls.slice();
  return vis.sort((a, b) => (rank.get(a.track) ?? -1) - (rank.get(b.track) ?? -1));
}

/** la pista del clip lo deja fuera: una pista de vídeo oculta no se ve ni sale en el vídeo; una de audio silenciada no suena ni sale en el vídeo */
function trackOff(doc, L) { const t = trackById(doc, L.track); return !!t && (t.kind === 'video' ? !!t.hidden : !!t.muted); }

/** ¿está libre la pista entre s y e? (sin contar `ignore`, una lista de ids o de capas) */
function spanFree(doc, id, s, e, ignore = []) {
  const ign = new Set(ignore.map(x => (typeof x === 'string' ? x : x.id)));
  return !doc.layers.some(M => M.track === id && !ign.has(M.id) && M.start < e - EPS && M.end > s + EPS);
}

/** Sobrescribir, como DaVinci: hace sitio en la pista para el tramo [s, e) sin tocar los clips `keep`.
 *  Lo de debajo se recorta, se parte en dos (la segunda mitad pierde el vínculo y el grupo) o desaparece si queda menos de 0,1 s.
 *  Devuelve cuántos clips ha tocado. El que llama hace el commit (un solo paso de Deshacer) y limpia los vínculos (cleanLinks). */
function overwriteSpan(doc, id, s, e, keep = []) {
  const keepSet = new Set(keep.map(x => (typeof x === 'string' ? x : x.id)));
  let n = 0;
  for (const M of [...doc.layers]) {
    if (M.track !== id || keepSet.has(M.id) || !(M.start < e - EPS && M.end > s + EPS)) continue;
    n++;
    const left = s - M.start, right = M.end - e, leftOk = left >= MINLEN - EPS, rightOk = right >= MINLEN - EPS;
    if (!leftOk && !rightOk) { doc.layers.splice(doc.layers.indexOf(M), 1); continue; }
    if (leftOk && rightOk) {
      const C = clone(M); C.id = uid(); delete C.link; delete C.group; delete C.trans; C.inAnim = 'none';
      C.start = e; if (isMedia(C)) C.from = (M.from || 0) + (e - M.start);
      M.end = s; doc.layers.splice(doc.layers.indexOf(M) + 1, 0, C);
    } else if (leftOk) M.end = s;
    else { if (isMedia(M)) M.from = (M.from || 0) + (e - M.start); M.start = e; }
  }
  return n;
}

/** Pone una capa nueva (todavía fuera de doc.layers) en su pista y la añade a la lista.
 *  Un gráfico va a la pista de vídeo libre más baja por encima del vídeo que hay en ese tramo (o a una nueva);
 *  un vídeo, a V1 si está libre en ese tramo (si no, a una pista nueva debajo de todo, el metraje va debajo de los textos) y su audio (`mate`), a la A libre más baja; un audio, a la A libre más baja.
 *  `floor`: ordinal mínimo (se usa para apilar varias capas nuevas en el orden en que llegan). Devuelve el ordinal elegido. */
function placeLayer(doc, L, { mate = null, floor = 0 } = {}) {
  const kind = kindOf(L), s = L.start, e = L.end;
  let base = floor;
  if (kind === 'video' && L.type !== 'video') {
    const vt = tracksOf(doc, 'video');
    vt.forEach((t, i) => { if (doc.layers.some(M => M.track === t.id && M.type === 'video' && M.start < e - EPS && M.end > s + EPS)) base = Math.max(base, i + 1); });
  }
  const lowestFree = (kind, from, S, E) => { let o = from + 1; for (;; o++) { const t = tracksOf(doc, kind)[o - 1]; if (!t || spanFree(doc, t.id, S, E)) return o; } };
  let ord = lowestFree(kind, base, s, e);
  // un vídeo es el metraje sobre el que van los textos: V1 si está libre en ese tramo; si no, una pista nueva debajo de todo (como siempre: debajo de todo)
  if (L.type === 'video' && ord > 1) { addTrack(doc, 'video', 1); ord = 1; }
  L.track = ensureOrdinal(doc, kind, ord).id; doc.layers.push(L);
  if (mate) { mate.track = ensureOrdinal(doc, kindOf(mate), lowestFree(kindOf(mate), 0, mate.start, mate.end)).id; doc.layers.push(mate); } // el audio, en la A libre más baja
  return ord;
}

/** varias capas nuevas (un elemento rápido o de la biblioteca, en el orden de dibujo): cada una, encima de las que se solapan con ella */
function placeLayers(doc, ls) {
  const placed = [];
  for (const L of ls) {
    const floor = Math.max(0, ...placed.filter(([Q]) => kindOf(Q) === kindOf(L) && Q.start < L.end - EPS && Q.end > L.start + EPS).map(([, o]) => o));
    placed.push([L, placeLayer(doc, L, { floor })]);
  }
}

/** copias de clips (todavía fuera de doc.layers, con el `track` de sus originales): las baja o sube juntas, el mismo número de pistas,
 *  hasta una posición donde todas quepan sin solaparse (la pista de vídeo de encima, y su audio en la A de encima). Las añade a la lista. */
function placeCopies(doc, copies) {
  const ord = L => ordinalOf(doc, trackOf(doc, L)) || 1;
  for (let shift = 1; ; shift++) {
    const ok = copies.every(L => { const t = tracksOf(doc, kindOf(L))[ord(L) - 1 + shift]; return !t || spanFree(doc, t.id, L.start, L.end); });
    if (ok) { for (const L of copies) { L.track = ensureOrdinal(doc, kindOf(L), ord(L) + shift).id; doc.layers.push(L); } return shift; }
  }
}

/** quita una pista si está vacía; devuelve si la ha quitado */
function removeTrack(doc, id) {
  if (clipsOn(doc, id).length) return false;
  const n = (doc.tracks || []).length; doc.tracks = (doc.tracks || []).filter(t => t.id !== id); renumber(doc); return doc.tracks.length < n;
}

/** Compactar pistas: junta los clips que no se solapan en el menor número de pistas, sin cambiar lo que se ve
 *  (un clip solo baja a una pista libre si ningún clip que coincida con él en el tiempo queda de repente por encima o por debajo de donde estaba).
 *  Luego quita las pistas que se quedan vacías. Devuelve cuántas pistas se han quitado. */
function compactTracks(doc) {
  ensureTracks(doc);
  const before = doc.tracks.length;
  for (const kind of ['video', 'audio']) {
    const tl = tracksOf(doc, kind), ord = new Map(tl.map((t, i) => [t.id, i]));
    for (let k = 1; k < tl.length; k++) {
      for (const M of clipsOn(doc, tl[k].id).sort((a, b) => a.start - b.start)) {
        const near = doc.layers.filter(Q => Q !== M && kindOf(Q) === kind && Q.start < M.end - EPS && Q.end > M.start + EPS);
        for (let j = 0; j < k; j++) {
          // lo que coincide con M y está en las pistas j…k-1 pasaría a quedar por encima de M (en vídeo importa el orden; en audio no)
          if (kind === 'video' && near.some(Q => { const o = ord.get(Q.track); return o >= j && o < k; })) continue;
          if (kind === 'audio' && !spanFree(doc, tl[j].id, M.start, M.end)) continue;
          if (kind === 'video' && !spanFree(doc, tl[j].id, M.start, M.end)) continue;
          M.track = tl[j].id; break;
        }
      }
    }
  }
  doc.tracks = doc.tracks.filter(t => clipsOn(doc, t.id).length || (tracksOf(doc, t.kind)[0] === t));
  renumber(doc);
  return before - doc.tracks.length;
}

/** pista del conector: «V2», «A1» o el nombre de una pista; devuelve su id o null */
function trackByRef(doc, ref) {
  const s = String(ref ?? '').trim(); if (!s) return null;
  const hit = (doc.tracks || []).find(t => t.name === s) || (doc.tracks || []).find(t => (t.name || '').toLowerCase() === s.toLowerCase());
  if (hit) return hit.id;
  const m = /^([va])\s*(\d{1,3})$/i.exec(s); if (!m) return null;
  const t = tracksOf(doc, m[1].toLowerCase() === 'v' ? 'video' : 'audio')[+m[2] - 1]; return t ? t.id : null;
}

/** Pistas pedidas desde fuera (conector): cada capa con `pista` ("V2", "A1") pasa a esa pista (se crean las que falten) y se quita el campo.
 *  Lo que no vale (formato raro, vídeo en pista de audio…) se ignora y se avisa. Devuelve los clips que se han movido. */
function assignPistas(doc, ls, avisos = []) {
  const moved = [];
  for (const L of ls) {
    if (L.pista === undefined) continue;
    const p = String(L.pista).trim(); delete L.pista;
    const m = /^([va])\s*(\d{1,2})$/i.exec(p), name = L.name || L.type;
    if (!m || +m[2] < 1) { avisos.push(`«${name}»: la pista «${p}» no vale (usa V1, V2… para vídeo y gráficos, A1… para audio): se usa una pista propia`); continue; }
    const kind = m[1].toLowerCase() === 'v' ? 'video' : 'audio';
    if (kind !== kindOf(L)) { avisos.push(`«${name}»: un clip ${L.type} va en pistas ${kindOf(L) === 'audio' ? 'de audio (A1…)' : 'de vídeo (V1…)'}, no en «${p}»: se usa una pista propia`); continue; }
    L.track = ensureOrdinal(doc, kind, +m[2]).id; moved.push(L);
  }
  return moved;
}

/** Dos clips de una misma pista no se solapan: el que se acaba de colocar (o el posterior) pasa a una pista nueva encima, y se avisa.
 *  `movers`: los clips que se han puesto o cambiado en esta orden (los que se apartan primero). Nada se pierde. */
function separateOverlaps(doc, avisos = [], movers = []) {
  const mv = new Set(movers);
  for (const t of [...(doc.tracks || [])]) {
    const kept = [];
    for (const C of doc.layers.filter(L => L.track === t.id && Number.isFinite(L.start) && Number.isFinite(L.end)).sort((a, b) => a.start - b.start)) {
      const K = kept.find(k => k.start < C.end - EPS && k.end > C.start + EPS);
      if (!K) { kept.push(C); continue; }
      const out = mv.has(C) || !mv.has(K) ? C : K; if (out === K) kept[kept.indexOf(K)] = C;
      out.track = addTrack(doc, kindOf(out)).id;
      avisos.push(`«${out.name || out.type}» se solapa con «${(out === C ? K : C).name || (out === C ? K : C).type}» en ${t.name}: pasa a ${trackById(doc, out.track).name}`);
    }
  }
  return avisos;
}

export { assignPistas, separateOverlaps, trackOff, kindOf, isMedia, tracksOf, trackById, ordinalOf, trackOf, clipsOn, sortTracks, renumber, addTrack, ensureOrdinal, ensureTracks, drawOrder, spanFree, overwriteSpan, placeLayer, placeLayers, placeCopies, removeTrack, compactTracks, trackByRef };
