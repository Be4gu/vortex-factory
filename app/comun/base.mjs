// Qué ha usado cada resultado y si sigue igual. Lo usan el servidor y la pantalla, para que los dos digan lo mismo.

function huella(t) { // cyrb53: corta y suficiente para saber si un texto ha cambiado
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 'b1:' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const de = (p, id) => p.tarjetas.find(t => t.id === id);
export const fuentes = (p, e) => p.flechas.filter(f => f[1] === e.id).map(f => de(p, f[0])).filter(Boolean);
/** lo aprobado de un resultado que le sirve a ese encargo: null si no hay nada aprobado; si el encargo es para una idea concreta, solo esa */
export function aprobado(t, e) {
  if (t.clase !== 'resultado') return [];
  if (e.idea?.de === t.id) { const i = t.ideas?.[e.idea.k]; return i?.estado === 'ok' ? [i.titulo] : null; }
  const ok = t.ideas?.filter(i => i.estado === 'ok').map(i => i.titulo) || [];
  return t.estado === 'ok' || ok.length ? ok : null;
}
/** -> { base: { tarjeta: huella }, faltan: [tarjetas sin nota] } */
export function baseDe(p, e, notas) {
  const base = { [e.id]: huella(`${e.titulo}\n${e.texto}`) }, faltan = [];
  for (const t of fuentes(p, e)) { const ok = aprobado(t, e); if (!ok) continue; const n = notas.get(t.nota); if (!n) { faltan.push(t); continue; } base[t.id] = huella([n.huella, ...ok].join('|')); }
  return { base, faltan };
}
/** el último resultado de un encargo que no se ha descartado */
export const ultimo = (p, enc) => p.tarjetas.filter(t => t.encargo === enc && t.estado !== 'no').reduce((a, b) => (!a || (b.hecho || 0) >= (a.hecho || 0) ? b : a), null);

/** -> { anterior } si hay otro más nuevo, { desfasado: [por qué] } si ha cambiado algo de lo que usó, o {} */
export function comoEsta(p, r, notas, nombre = t => t.titulo || t.nota, vistos = new Set()) {
  const e = r.encargo && de(p, r.encargo); if (!e || vistos.has(r.id) || r.estado === 'no') return {};
  if (ultimo(p, e.id)?.id !== r.id) return { anterior: true };
  const antes = r.base; if (!antes || !notas.size || !Object.values(antes).every(v => v.startsWith('b1:'))) return {}; // hecho antes de que se apuntara
  vistos.add(r.id);
  const { base, faltan } = baseDe(p, e, notas), falta = new Set(faltan.map(t => t.id)), m = [];
  if (base[e.id] !== antes[e.id]) m.push('Has cambiado el encargo');
  for (const k in base) if (k !== e.id) { const t = de(p, k); if (!(k in antes)) m.push(`Ahora usa también «${nombre(t)}»`); else if (base[k] !== antes[k]) m.push(`Ha cambiado «${nombre(t)}»`); }
  for (const k in antes) if (!(k in base) && !falta.has(k) && k !== e.id) { const t = de(p, k); m.push(t ? `Ya no usa «${nombre(t)}»` : 'Has quitado algo de lo que usó'); }
  for (const t of fuentes(p, e)) if (t.clase === 'resultado' && Object.hasOwn(antes, t.id) && comoEsta(p, t, notas, nombre, vistos).desfasado) m.push(`Sale de «${nombre(t)}», que está desfasado`);
  return m.length ? { desfasado: m } : {};
}

