/* ============================================================
   BIBLIOTECA: elementos que crea Claude con el conector y se guardan para siempre
   en <app>/biblioteca/ (la app la lee igual que inbox/; ver services/library.js).
   - iconos: trazos SVG que se usan como el icono de un sticker ({"type":"sticker","icon":"<id>"});
   - formas: trazos SVG en una sola capa de forma ({"type":"shape","shape":"<id>"}), que se pueden dibujar trazo a trazo;
   - grupos: capas ya montadas (coordenadas 1920×1080, tiempos desde 0) que se insertan
     desde el menú o con {"type":"elemento","nombre":"<id>"} en una escena.
   ============================================================ */

/* id de un elemento a partir de su nombre (igual que en el conector) */
const libId = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** @type {{ version: any, icons: { id: string, nombre: string, descripcion: string }[], shapes: { id: string, nombre: string, descripcion: string }[], groups: Map<string, any> }} */
const LIBRARY = { version: null, icons: [], shapes: [], groups: new Map() };
const LISTENERS = new Set();
/** avisa cuando cambia la biblioteca; devuelve la función para dejar de escuchar */
function onLibraryChange(fn) { LISTENERS.add(fn); return () => LISTENERS.delete(fn); }
function setLibrary({ version, icons, shapes = [], groups }) {
  LIBRARY.version = version; LIBRARY.icons = icons; LIBRARY.shapes = shapes; LIBRARY.groups = new Map(groups.map(g => [g.id, g]));
  for (const fn of LISTENERS) fn();
}
/** grupos que se pueden usar en un módulo ('motion' o 'thumb') */
const groupsFor = kind => [...LIBRARY.groups.values()].filter(g => g.para === 'ambos' || g.para === (kind === 'motion' ? 'animacion' : 'miniatura'));

/* ---------- validación de un dibujo vectorial: icono (raw.icono) o forma (raw.forma) ----------
   Los datos vienen de un archivo: se comprueba todo. */
const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-.,\s]+$/;
function cleanIcon(raw, key = 'icono') {
  const ic = raw && raw[key]; if (!ic) return null;
  const vb = String(ic.viewBox || '0 0 24 24').trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) return null;
  const size = Math.max(vb[2], vb[3]);
  const trazos = (Array.isArray(ic.trazos) ? ic.trazos : []).slice(0, 60).map(t => {
    const d = typeof t === 'string' ? t : t && t.d;
    if (typeof d !== 'string' || !d.trim() || d.length > 20000 || !PATH_D.test(d)) return null;
    const g = Number(t && t.grosor);
    return { d, relleno: !!(t && t.relleno), grosor: Number.isFinite(g) && g > 0 ? Math.min(g, size / 4) : size / 12 };
  }).filter(Boolean);
  return trazos.length ? { vb, trazos } : null;
}
/* forma: como un icono, pero `grosor` multiplica el grosor de la capa y cada trazo puede ir ahusado
   ({ inicio, fin } o una lista de grosores); el ahusado se guarda siempre como lista */
function cleanShape(raw) {
  const f = cleanIcon(raw, 'forma'); if (!f) return null;
  const src = raw.forma.trazos.filter(t => { const d = typeof t === 'string' ? t : t && t.d; return typeof d === 'string' && d.trim() && d.length <= 20000 && PATH_D.test(d); });
  const k = v => { const n = Number(v); return Number.isFinite(n) ? Math.min(20, Math.max(0, n)) : null; };
  f.trazos = f.trazos.map((t, i) => {
    const s = typeof src[i] === 'object' ? src[i] : {}, a = s.ahusado;
    // perfil de grosor: { inicio, fin } o una lista de grosores repartidos a lo largo del trazo ([0.9, 2, 4.6, 0])
    const lista = Array.isArray(a) ? a.slice(0, 32).map(k) : a && typeof a === 'object' ? [k(a.inicio), k(a.fin)] : null;
    const ahusado = lista && lista.length >= 2 && lista.every(v => v !== null) ? lista : null;
    return { d: t.d, relleno: t.relleno, grosor: k(s.grosor) ?? 1, ahusado };
  });
  return f;
}

/* ---------- campos editables de un grupo (J.4) ----------
   raw = [{ id, etiqueta, tipo: 'texto'|'imagen'|'color', capa: ref | [ref…], prop?, valor?, inicial?: ref }]
   ref = nombre de una capa del grupo (o su número, 0 = la primera). prop por defecto: text / src / fill.
   inicial: capa que recibe la primera letra del valor (el «L» del avatar de un comentario).
   Devuelve campos limpios con idx (posiciones en las capas ya limpias); los que no apuntan a ninguna capa se descartan. */
const CAMPO_TIPOS = { texto: ['text'], imagen: ['src'], color: ['fill', 'stroke', 'shadowColor', 'boxColor'] };
const HEX6 = /^#[0-9a-f]{6}$/i;
function cleanCampos(raw, capas) {
  const out = [], seen = new Set();
  const find = ref => {
    const refs = Array.isArray(ref) ? ref : [ref], idx = [];
    for (const r of refs.slice(0, 20)) {
      if (typeof r === 'number' || (typeof r === 'string' && /^\d+$/.test(r))) { if (capas[+r]) idx.push(+r); continue; }
      if (typeof r !== 'string') continue;
      const exact = capas.map((L, i) => (L.name === r ? i : -1)).filter(i => i >= 0);
      idx.push(...(exact.length ? exact : capas.map((L, i) => ((L.name || '').toLowerCase() === r.toLowerCase() ? i : -1)).filter(i => i >= 0)));
    }
    return [...new Set(idx)];
  };
  for (const c of (Array.isArray(raw) ? raw : []).slice(0, 12)) {
    if (!c || typeof c !== 'object') continue;
    const id = String(c.id ?? '').trim(); if (!/^[\w-]{1,30}$/.test(id) || seen.has(id)) continue;
    const tipo = Object.keys(CAMPO_TIPOS).includes(c.tipo) ? c.tipo : null; if (!tipo) continue;
    const prop = CAMPO_TIPOS[tipo].includes(c.prop) ? c.prop : CAMPO_TIPOS[tipo][0], idx = find(c.capa); if (!idx.length) continue;
    const L0 = capas[idx[0]];
    let valor = typeof c.valor === 'string' ? c.valor.slice(0, 400) : tipo === 'texto' && typeof L0[prop] === 'string' ? L0[prop] : '';
    if (tipo === 'color' && !HEX6.test(valor)) valor = HEX6.test(L0[prop]) ? L0[prop] : '#ffffff';
    seen.add(id);
    const ini = tipo === 'texto' && c.inicial != null ? find(c.inicial) : [];
    out.push({ id, etiqueta: String(c.etiqueta ?? id).slice(0, 60), tipo, prop, capa: c.capa, valor, idx, ...(ini.length ? { inicial: c.inicial, idxInicial: ini } : {}) });
  }
  return out;
}
/* cambios que los campos de un grupo hacen a sus capas: Map(posición → { prop: valor }).
   valores = { id: valor }; solo cuentan los campos que vienen (los demás se quedan con lo que ya tiene la capa). */
function camposOverrides(g, valores) {
  const m = new Map();
  if (!g || !Array.isArray(g.campos) || !valores || typeof valores !== 'object') return m;
  const put = (i, p, v) => m.set(i, { ...(m.get(i) || {}), [p]: v });
  for (const c of g.campos) {
    if (!Object.prototype.hasOwnProperty.call(valores, c.id)) continue;
    let v = valores[c.id]; if (v == null) continue;
    if (c.tipo === 'texto') v = String(v).slice(0, 400);
    else if (c.tipo === 'color') { v = String(v); if (!HEX6.test(v)) continue; v = v.toLowerCase(); }
    else { v = String(v).trim(); if (/^lib-[\w-]{1,80}$/.test(v)) { /* ya es una foto de la app */ } else if (/^[\w-]{1,40}$/.test(v)) v = 'lib-' + g.id + '-' + v; else continue; }
    for (const i of c.idx) put(i, c.prop, v);
    if (c.idxInicial) { const t = String(v).replace(/^[@\s]+/, ''); for (const i of c.idxInicial) put(i, c.prop, (t[0] || '?').toUpperCase()); }
  }
  return m;
}

export { cleanCampos, camposOverrides, libId, LIBRARY, onLibraryChange, setLibrary, groupsFor, cleanIcon, cleanShape };
