import KIT_BASE from '../../docs/marca/kit.json';
import KIT_IA_BASE from '../../docs/marca/burbujas.json';
import { AJUSTES } from './ajustes.js';

/* ============================================================
   KITS DE MARCA — fuente única
   Hay varios kits: 'principal' (docs/marca/kit.json, el de siempre) e 'burbujas' (docs/marca/burbujas.json).
   Los colores, las fuentes, el usuario y las animaciones salen del json de cada kit. Lo que se crea (estilos rápidos, texto, plantillas de
   miniatura, elementos rápidos, subtítulos y las piezas de marca) lo lee de aquí, con kit() en el momento de crearlo: así, cambiar un
   color en «Kit de marca» cambia lo que se crea después. Los proyectos ya guardados no se tocan: llevan sus colores dentro.
   Cada proyecto recuerda su kit en `doc.kit` (ausente = 'principal'); al abrir un proyecto, su kit pasa a ser el activo y kit() sin argumentos devuelve el activo.
   Los ajustes del usuario (colores y @usuario) se guardan por kit: la clave antigua 'beagu-kit-marca' sigue siendo la de Mi canal.
   ============================================================ */
const KIT_DEFECTO = 'principal';
const HEX = /^#[0-9a-f]{6}$/i;
/** un kit de docs/marca con lo que haya cambiado quien usa la app en sus ajustes (servidor/ajustes.cjs): nombre, usuario y colores */
function conLoSuyo(base, suyo) {
  const colores = { ...base.colores }; for (const [k, v] of Object.entries(suyo?.colores || {})) if (k in colores && (HEX.test(String(v)) || /^rgba?\(/.test(String(v)))) colores[k] = String(v);
  return { ...base, ...(suyo?.nombre ? { nombre: String(suyo.nombre) } : {}), ...(suyo?.usuario ? { usuario: String(suyo.usuario) } : {}), colores };
}
const SUYA = AJUSTES.marca || {}, KIT = conLoSuyo(KIT_BASE, SUYA.principal), KIT_IA = conLoSuyo(KIT_IA_BASE, SUYA.burbujas);
/** nombres antiguos de un kit que pueden llevar proyectos ya hechos -> su id de ahora */
const ALIAS = new Map(Object.entries(SUYA).flatMap(([id, k]) => (Array.isArray(k?.alias) ? k.alias : []).map(a => /** @type {[string, string]} */ ([String(a), id]))));
const USUARIO = /^@[\w.]{1,30}$/;

/** los kits: json, clave de localStorage y colores editables ([clave, nombre]); el resto de colores se calculan a partir de ellos */
const KITS = {
  'principal': { id: 'principal', json: KIT, clave: 'beagu-kit-marca', editables: [['cianOscuro', 'Color oscuro'], ['cianClaro', 'Color de resalte'], ['papel', 'Color claro'], ['tinta', 'Fondo']] },
  'burbujas': { id: 'burbujas', json: KIT_IA, clave: 'beagu-kit-marca-burbujas', editables: /** @type {string[][]} */ (KIT_IA.editables) },
};
/** los 4 colores que se pueden cambiar en Mi canal (compatibilidad) */
const COLORES_EDITABLES = KITS['principal'].editables;
const KITS_LISTA = Object.values(KITS).map(k => ({ id: k.id, nombre: k.json.nombre }));
const deAhora = id => (typeof id === 'string' && ALIAS.has(id) ? /** @type {string} */ (ALIAS.get(id)) : id);
const idValido = id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(KITS, deAhora(id));
const resolver = id => (idValido(id) ? deAhora(id) : activo);

const FUENTE_TITULOS = KIT.fuentes.titulos.familia, FUENTE_MONO = KIT.fuentes.mono.familia;
/** animaciones del kit: entrada (k-rise) y subtítulos; duraciones en segundos y distancia en em */
const ANIM = { riseEm: .35, entrada: .3, subtitulo: .18, bz: [0, 0, .58, 1], escalon: [0, .12, .26], listaDesde: .35, listaPaso: .22 };

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = v => '#' + v.map(x => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('').toUpperCase();
const mezcla = (a, b, k) => { const p = rgb(a), q = rgb(b); return hex(p.map((x, i) => x + (q[i] - x) * k)); };
/** «rgba(6,40,49,.82)» -> { color: '#062831', a: .82 } (las capas llevan color y opacidad por separado) */
function rgbaAHex(s) { const m = String(s).match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?/); return m ? { color: hex([+m[1], +m[2], +m[3]]), a: m[4] == null ? 1 : +m[4] } : { color: '#000000', a: 1 }; }

/** el kit activo: el del proyecto abierto */
let activo = KIT_DEFECTO;
/** ajustes del usuario de cada kit: { cianClaro?: '#…', usuario?: '@…' } */
const ajustesDe = Object.fromEntries(Object.keys(KITS).map(id => [id, leer(id)]));
const oyentes = new Set();
function leer(id) {
  const K = KITS[id];
  try {
    const o = JSON.parse(localStorage.getItem(K.clave) || [...ALIAS].filter(([, id]) => id === K.id).map(([a]) => localStorage.getItem('beagu-kit-marca-' + a)).find(Boolean) || '{}'), r = {};
    for (const [k] of K.editables) if (typeof o[k] === 'string' && HEX.test(o[k])) r[k] = o[k].toUpperCase();
    if (typeof o.usuario === 'string' && USUARIO.test(o.usuario.trim())) r.usuario = o.usuario.trim();
    return r;
  } catch (e) { return {}; }
}
function guardar(id) {
  try { localStorage.setItem(KITS[id].clave, JSON.stringify(ajustesDe[id])); } catch (e) { /* sin almacenamiento: vale para esta sesión */ }
  enviarAlServidor(id);
}
/** el kit completo en el formato de su json de docs/marca (con `id`), con los colores y el usuario de ahora */
function kitCompleto(id) {
  id = resolver(id); const k = kit(id), colores = {};
  for (const n of Object.keys(KITS[id].json.colores)) colores[n] = k[n];
  return { ...KITS[id].json, id, colores, usuario: k.usuario };
}
/* el conector lee el kit de exportados/kits-de-marca/<id>.json (y, el de Mi canal, también de exportados/kit-de-marca.json): lo escribe el servidor local;
   sin servidor (o en una prueba sin él) se queda solo en localStorage */
function enviarAlServidor(id) {
  try { if (typeof fetch !== 'function' || !/^https?:/.test(location.protocol)) return; fetch('api/kit-marca', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(kitCompleto(id)) }).catch(() => {}); } catch (e) { /* sin servidor */ }
}

/** El kit tal como está ahora (con lo que haya cambiado el usuario): colores, usuario y fuentes. Sin argumento, el kit activo.
 *  Los colores derivados siguen al cambiar los suyos; sin cambios valen exactamente los del json.
 *  Todos los kits traen los nombres de color de Mi canal (cianClaro, cianOscuro, papel, tinta, etiqueta, textoCaja, panel, blanco) para que lo genérico
 *  (estilos rápidos, texto, formas) funcione con cualquiera; en el de la IA son alias de sus colores (cian, morado noche, lila, morado vivo…).
 *  Además: `resalte` (color de la palabra que suena), `fondo` (color de fondo de un proyecto nuevo) y `agrupar` (grupos de subtítulos: { maxPal, maxCar }). */
function kit(id) {
  id = resolver(id); const K = KITS[id], aj = ajustesDe[id], c = { ...K.json.colores };
  for (const [k] of K.editables) if (aj[k]) c[k] = aj[k];
  const usuario = aj.usuario || K.json.usuario;
  if (id === 'burbujas') {
    const panel = `rgba(${rgb(c.moradoNoche).join(',')},.82)`, p = rgbaAHex(panel);
    return { ...c, id, nombre: K.json.nombre, cianClaro: c.cian, cianOscuro: c.moradoNoche, papel: c.lila, etiqueta: c.moradoVivo, textoCaja: c.blanco, panel, panelColor: p.color, panelA: p.a,
      resalte: c.cian, fondo: c.moradoNoche, agrupar: { maxPal: 4, maxCar: 24, signos: true }, usuario, titulos: K.json.fuentes.titulos.familia, mono: K.json.fuentes.titulos.familia };
  }
  if (aj.cianOscuro) c.panel = `rgba(${rgb(mezcla(c.cianOscuro, '#000000', .4)).join(',')},.82)`;
  if (aj.cianOscuro || aj.cianClaro) c.etiqueta = mezcla(c.cianOscuro, c.cianClaro, .25);
  if (aj.papel) c.textoCaja = mezcla(c.papel, '#FFFFFF', .6);
  const p = rgbaAHex(c.panel);
  return { ...c, id, nombre: K.json.nombre, panelColor: p.color, panelA: p.a, resalte: c.cianClaro, fondo: c.tinta, agrupar: { maxPal: 2, maxCar: 10 }, usuario, titulos: FUENTE_TITULOS, mono: FUENTE_MONO };
}
/** el id del kit activo */
const kitActivo = () => activo;
/** cambia el kit activo (un id desconocido se ignora); avisa a los oyentes si cambia */
function setKitActivo(id) { id = deAhora(id); if (!idValido(id) || id === activo) return; activo = id; avisar(); }
/** el kit de un documento: su campo `kit` o, si falta o no existe, 'principal' */
const kitDeDoc = doc => (doc && idValido(doc.kit) ? deAhora(doc.kit) : KIT_DEFECTO);
/** el json de un kit (tal como está en docs/marca) */
const kitJson = id => KITS[resolver(id)].json;
/** colores editables de un kit: [[clave, nombre]…] */
const editablesDe = id => KITS[resolver(id)].editables;
/** pone en el documento el kit activo (solo si no es el de siempre: los proyectos sin campo siguen siendo de Mi canal) */
function conKitActivo(doc) { if (doc && typeof doc === 'object' && doc.kit === undefined && activo !== KIT_DEFECTO) doc.kit = activo; return doc; }

/** cambia colores y/o usuario del kit `id` (por defecto, el activo; los valores no válidos se ignoran); un valor igual al del json se quita de lo guardado */
function setKit(parcial, id) {
  id = resolver(id); const K = KITS[id], aj = ajustesDe[id];
  for (const [k] of K.editables) if (typeof parcial[k] === 'string' && HEX.test(parcial[k])) { if (parcial[k].toUpperCase() === K.json.colores[k].toUpperCase()) delete aj[k]; else aj[k] = parcial[k].toUpperCase(); }
  if (typeof parcial.usuario === 'string' && USUARIO.test(parcial.usuario.trim())) { if (parcial.usuario.trim() === K.json.usuario) delete aj.usuario; else aj.usuario = parcial.usuario.trim(); }
  guardar(id); avisar();
}
function reiniciarKit(id) { id = resolver(id); ajustesDe[id] = {}; guardar(id); avisar(); }
const hayCambios = id => Object.keys(ajustesDe[resolver(id)]).length > 0;
const avisar = () => oyentes.forEach(f => { try { f(kit()); } catch (e) { /* un oyente roto no frena a los demás */ } });
/** avisa cuando cambia el kit (sus colores o el kit activo); devuelve la función que quita el aviso */
function onKit(f) { oyentes.add(f); return () => oyentes.delete(f); }

/* «sombra suave» del kit.json de Mi canal (0 .03em .04em #000a, 0 0 .3em #000a, 0 0 .8em #0005) -> [[x, y, desenfoque, opacidad]…] en píxeles para una letra de `size` px */
const SOMBRA = String(KIT.piezas.subtitulos.sombra).replace(/^[^:]*:\s*/, '').split(/\s*,\s*/).map(t => {
  const m = t.trim().split(/\s+/), em = v => parseFloat(v) || 0, al = m[3] ? parseInt(m[3].slice(1).padEnd(4, 'f').slice(3, 4).repeat(2), 16) / 255 : 1;
  return [em(m[0]), em(m[1]), em(m[2]), al];
});
const sombraSuave = size => SOMBRA.map(([x, y, b, a]) => [+(x * size).toFixed(2), +(y * size).toFixed(2), +(b * size).toFixed(2), +a.toFixed(3)]);

/** tamaño de una pieza del kit (px) en un lienzo de DW × DH: el del json del kit para 1080×1920 (vertical, cuadrado, 4:5) o 1920×1080 (horizontal) */
function tamanoPieza(pieza, DW, DH, id) { const t = KITS[resolver(id)].json.piezas[pieza]?.tamano; return t ? (DW > DH ? t['1920x1080'] : t['1080x1920']) : 0; }

export { KIT, KITS_LISTA, KIT_DEFECTO, kit, kitActivo, setKitActivo, kitDeDoc, kitJson, editablesDe, idValido, conKitActivo, kitCompleto, setKit, reiniciarKit, hayCambios, onKit, COLORES_EDITABLES, FUENTE_TITULOS, FUENTE_MONO, ANIM, sombraSuave, tamanoPieza, rgbaAHex, mezcla };
