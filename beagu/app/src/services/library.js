import { H, W } from '../core/base.js';
import { setCustomIcons } from '../engine/icons.js';
import { SHAPE_LIST } from '../engine/layers.js';
import { setCustomShapes } from '../engine/vector.js';
import { ASPECTS } from '../model/formats.js';
import { LIBRARY, cleanCampos, cleanIcon, cleanShape, libId, setLibrary } from '../model/library.js';
import { normalizeLayer, oneOf, str } from '../model/scene.js';
import { canvasFromSource, registerCanvas } from './images.js';

/* ---------- biblioteca en disco: <app>/biblioteca/index.json y un .json por elemento ----------
   La escribe el conector de Claude; la app la vuelve a leer cuando cambia `version` en el índice.
   Solo existe en la versión del ordenador: en claude.ai no hay carpeta y la biblioteca queda vacía. */
const FILE = /^[\w\-.]+\.json$/;

/* grupo: capas normalizadas en 1920×1080 (o en el lienzo vertical/cuadrado que diga «lienzo»: '9:16' → 1080×1920) con tiempos desde 0 (end 120 = hasta el final de la animación).
   `imagenes` = { clave: "data:image/…;base64,…" }: fotos que viajan con el elemento; una capa image con src = clave pasa a usar la foto (id «lib-<grupo>-<clave>») */
const MAX_CAPAS = 150;
const IMG_DATA = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const KEY_IMG = /^[\w-]{1,40}$/;
const libImgId = (gid, key) => 'lib-' + gid + '-' + key;
function cleanGroup(raw, gid = 'x') {
  const imgs = raw.imagenes && typeof raw.imagenes === 'object' ? raw.imagenes : {};
  const withImg = L => (L && L.type === 'image' && typeof L.src === 'string' && KEY_IMG.test(L.src) && typeof imgs[L.src] === 'string' && IMG_DATA.test(imgs[L.src]) ? { ...L, src: libImgId(gid, L.src) } : L);
  const asp = ASPECTS.find(a => a[0] === raw.lienzo && a[0] !== '16:9'), [GW, GH] = asp ? [asp[2], asp[3]] : [W, H]; // lienzo en el que se diseñó el grupo
  const capas = (Array.isArray(raw.capas) ? raw.capas : []).slice(0, MAX_CAPAS).map(L => normalizeLayer(withImg(L), true, GW, GH, 120)).filter(Boolean);
  if (!capas.length) return null;
  const xs = capas.map(L => L.x), ys = capas.map(L => L.y);
  const ancla = raw.ancla && Number.isFinite(+raw.ancla.x) && Number.isFinite(+raw.ancla.y)
    ? { x: +raw.ancla.x, y: +raw.ancla.y } : { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const ends = capas.map(L => (L.end >= 119.9 ? L.start + 2 : L.end));
  const campos = cleanCampos(raw.campos, capas); // campos editables que declara el grupo (J.4)
  // P.12: efecto(s) de sonido que lleva el elemento: { archivo: 'ES_… - Epidemic Sound.mp3', at, dur, vol, from?, nombre? } o una lista de ellos (uno por cada cosa que pasa)
  const unSonido = so => so && typeof so === 'object' && typeof so.archivo === 'string' && /^ES_[^\/:]{1,200}\.(mp3|wav|m4a|ogg|flac)$/i.test(so.archivo)
    ? { archivo: so.archivo, at: Math.max(0, Math.min(120, +so.at || 0)), dur: Math.max(.05, Math.min(60, +so.dur || 1.5)), vol: Math.max(0, Math.min(1, so.vol == null ? .8 : +so.vol)), ...(+so.from > 0 ? { from: Math.min(600, +so.from) } : {}), ...(typeof so.nombre === 'string' && so.nombre.trim() ? { nombre: so.nombre.trim().slice(0, 60) } : {}) } : null;
  const lista = (Array.isArray(raw.sonido) ? raw.sonido.slice(0, 40) : [raw.sonido]).map(unSonido).filter(Boolean);
  const sfx = lista.length > 1 ? lista : lista[0] || null;
  return { capas, ancla, para: oneOf(raw.para, ['animacion', 'miniatura', 'ambos'], 'ambos'), dur: Math.max(3, ...ends), ...(asp ? { lienzo: asp[0] } : {}), ...(campos.length ? { campos } : {}), ...(sfx ? { sfx } : {}) };
}

/* decodifica las fotos de un elemento y las deja listas para dibujar (y guardadas con el proyecto que las use) */
async function loadGroupImages(raw, gid) {
  const imgs = raw.imagenes && typeof raw.imagenes === 'object' ? raw.imagenes : {};
  for (const key of Object.keys(imgs).slice(0, 8)) {
    const data = imgs[key]; if (!KEY_IMG.test(key) || typeof data !== 'string' || data.length > 900000 || !IMG_DATA.test(data)) continue;
    try { const bmp = await createImageBitmap(await (await fetch(data)).blob()); const cv = canvasFromSource(bmp); bmp.close && bmp.close(); registerCanvas(cv, libImgId(gid, key)); } catch (e) { /* una foto rota no impide leer el elemento */ }
  }
}

/** vuelve a leer la biblioteca si ha cambiado; devuelve si había cambios */
async function refreshLibrary() {
  let idx;
  try { const r = await fetch('biblioteca/index.json', { cache: 'no-store' }); if (!r.ok) return false; idx = await r.json(); }
  catch (e) { return false; }
  if (!idx || idx.version === LIBRARY.version) return false;
  const raws = [];
  for (const it of (Array.isArray(idx.items) ? idx.items : []).slice(0, 300)) {
    if (!it || !FILE.test(it.file || '')) continue;
    try {
      const r = await fetch('biblioteca/' + it.file, { cache: 'no-store' }); if (!r.ok) continue;
      const raw = await r.json(), id = libId(raw.id || raw.nombre); if (!id) continue;
      raws.push({ raw, base: { id, nombre: str(raw.nombre, id).slice(0, 60), descripcion: str(raw.descripcion, '').slice(0, 300) } });
    } catch (e) { /* un archivo roto no impide leer los demás */ }
  }
  // primero los iconos y las formas: los grupos pueden llevar capas que los usan
  const icons = [], shapes = [], groups = [];
  for (const { raw, base } of raws) {
    if (raw.tipo === 'icono') { const ic = cleanIcon(raw); if (ic) icons.push({ ...base, ...ic }); }
    if (raw.tipo === 'forma' && !SHAPE_LIST.some(s => s[0] === base.id)) { const f = cleanShape(raw); if (f) shapes.push({ ...base, ...f }); }
  }
  setCustomIcons(icons); setCustomShapes(shapes);
  for (const { raw, base } of raws) if (raw.tipo === 'grupo') { const g = cleanGroup(raw, base.id); if (g) { groups.push({ ...base, ...g }); await loadGroupImages(raw, base.id); } }
  const summary = ({ id, nombre, descripcion }) => ({ id, nombre, descripcion });
  setLibrary({ version: idx.version, icons: icons.map(summary), shapes: shapes.map(summary), groups });
  return true;
}

export { refreshLibrary, cleanGroup };
