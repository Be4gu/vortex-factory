#!/usr/bin/env node
/* Conector MCP de Beagu Studio (antes «el usuario Studio»).
   - Deja escenas (animaciones o miniaturas) en la bandeja de entrada de la app: <carpeta>/app/inbox/.
     La app las guarda en sus proyectos en unos segundos.
   - Guarda elementos reutilizables (iconos y grupos de capas) en la biblioteca: <carpeta>/app/biblioteca/.
     La app los muestra en sus menús y las escenas los pueden usar por su nombre.
   Sin dependencias. El código fuente vive en app/conector/ y se empaqueta con `npm run conector`. */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');

const VERSION = '3.25.0';

/* ---------- carpeta de la app ---------- */
/* La carpeta que tiene dentro app/ (o lo que se diga en BEAGU_STUDIO_DIR). La app apunta dónde está en .vortex-factory.json, en la carpeta del usuario, cada vez que se abre */
function findAppDir() {
  const home = os.homedir(), apuntada = (() => { try { return path.dirname(JSON.parse(fs.readFileSync(path.join(home, '.vortex-factory.json'), 'utf8')).beagu); } catch (e) { return null; } })();
  const cands = [process.env.BEAGU_STUDIO_DIR, apuntada, path.join(__dirname, '..', '..', '..'),
    ...['Documents', 'Documentos', path.join('OneDrive', 'Documents'), path.join('OneDrive', 'Documentos')].map(d => path.join(home, d, 'BeaguStudio'))].filter(Boolean);
  for (const c of cands) { try { if (fs.existsSync(path.join(c, 'app', 'index.html'))) return c; } catch (e) {} }
  return null;
}
function appDir() {
  const dir = findAppDir();
  if (!dir) throw new Error('No encuentro Beagu Studio en este ordenador. Abre la app una vez para que apunte dónde está, o indica la ruta con la variable BEAGU_STUDIO_DIR.');
  return dir;
}
/** los ajustes de quien usa la app (servidor/ajustes.cjs): su nombre, sus carpetas y su marca */
function ajustes() { try { const d = findAppDir(); return JSON.parse(fs.readFileSync(process.env.VORTEX_AJUSTES || path.join(d, 'app', 'ajustes.json'), 'utf8')) || {}; } catch (e) { return {}; } }
/** Pone el nombre de quien la usa donde pone {{autor}}, y los colores de su marca, en un texto o en lo que haya dentro de un objeto. Sin nombre, «el usuario» */
function conAutor(x) {
  if (typeof x === 'string') {
    if (!x.includes('{{')) return x; const n = String(ajustes().autor || '').trim(); x = x.replaceAll('{{AUTOR}}', (n || 'el usuario').toUpperCase());
    if (/\{\{(marca|usuario)2?\}\}/.test(x)) x = x.replaceAll('{{marca}}', kitMarca().nombre).replaceAll('{{marca2}}', kitMarca(KIT_IA).nombre).replaceAll('{{usuario2}}', kitMarca(KIT_IA).usuario);
x = x.replace(/\{\{(oscuro|resalte|noche|vivo|acento|claro|tinta)\}\}/g, (_, q) => (q === 'oscuro' ? kitMarca().colores.cianOscuro : q === 'resalte' ? kitMarca().colores.cianClaro : kitMarca(KIT_IA).colores[{ noche: 'moradoNoche', vivo: 'moradoVivo', acento: 'cian', claro: 'lila', tinta: 'tinta' }[q]]));
    return n ? x.replaceAll('{{autor}}', n) : x.replace(/\b([dD])e \{\{autor\}\}/g, '$1el usuario').replace(/\b([aA]) \{\{autor\}\}/g, '$1l usuario').replace(/(^|[.!?:»\n]\s*)\{\{autor\}\}/g, '$1El usuario').replaceAll('{{autor}}', 'el usuario');
  }
  if (Array.isArray(x)) return x.map(conAutor);
  if (x && typeof x === 'object' && !Buffer.isBuffer(x)) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'data' ? v : conAutor(v)]));
  return x;
}
/* escribe un archivo de golpe (primero a .tmp y luego renombra) para que la app nunca lea uno a medias */
function writeAtomic(file, text) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, conAutor(text), 'utf8'); fs.renameSync(tmp, file); }
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } };

/* ---------- bandeja de entrada (escenas) ---------- */
/* «carpeta» de crear_animacion, crear_miniatura y crear_short_proyecto: la carpeta de «Mis animaciones» / «Mis miniaturas» donde la app
   guarda el proyecto (como el campo de la galería: hasta 40 caracteres). '' = sin carpeta pedida: la app conserva la que tuviera */
const carpetaGaleria = v => (typeof v === 'string' ? v.trim().slice(0, 40).trim() : '');
const enCarpeta = c => (c ? `, en la carpeta «${c}»` : '');
/* extra: campos de más para las órdenes (p. ej. { modulo } en la orden «borrar») */
function writeInbox(tipo, nombre, escena, extra = {}) {
  const dir = appDir();
  const inbox = path.join(dir, 'app', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const file = `${id}.json`;
  const data = { id, tipo, nombre, creado: new Date().toISOString(), escena, ...extra };
  const body = JSON.stringify(data);
  if (body.length > 2_000_000) throw new Error('La escena es demasiado grande (máximo 2 MB).');
  fs.writeFileSync(path.join(inbox, file), body, 'utf8');
  const idxPath = path.join(inbox, 'index.json');
  const idx = readJson(idxPath, { items: [] }); if (!Array.isArray(idx.items)) idx.items = [];
  idx.items.push({ id, file, tipo, nombre, creado: data.creado });
  const drop = idx.items.length > 60 ? idx.items.splice(0, idx.items.length - 60) : [];
  for (const it of drop) { try { fs.unlinkSync(path.join(inbox, it.file)); } catch (e) {} }
  writeAtomic(idxPath, JSON.stringify(idx, null, 1));
  return { dir, id };
}

/* ---------- biblioteca (elementos reutilizables) ---------- */
const BUILTIN_ICONS = ['rodilla', 'mancuerna', 'rayo', 'montana', 'corazon', 'bici', 'crono', 'bota', 'pez'];
const RESERVED_ICONS = [...BUILTIN_ICONS, 'numero', 'ninguno'];
const BUILTIN_SHAPES = ['rect', 'circle', 'ring', 'arrow', 'curve', 'underline', 'burst', 'badge', 'ruta-track', 'perfil-mini', 'cumbre', 'linea-disc', 'piquito']; // las cinco últimas son los motivos de los kits de marca (src/engine/motivos.js)
/* id a partir del nombre: «Tienda de campaña» → «tienda-de-campana» (igual que en la app) */
const libId = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const libDir = () => path.join(appDir(), 'app', 'biblioteca');
function readLibrary() {
  let dir; try { dir = libDir(); } catch (e) { return []; }
  const idx = readJson(path.join(dir, 'index.json'), { items: [] });
  return (Array.isArray(idx.items) ? idx.items : []).map(it => {
    const data = readJson(path.join(dir, it.file), null);
    return data ? { ...it, data } : null;
  }).filter(Boolean);
}
function saveLibraryIndex(dir, items) {
  writeAtomic(path.join(dir, 'index.json'), JSON.stringify({ version: Date.now(), items: items.map(({ data, ...it }) => it) }, null, 1));
}
const findElement = (items, nombre) => items.find(it => it.id === libId(nombre));

const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-.,\s]+$/;
const LAYER_TYPES = ['text', 'shape', 'sticker', 'image', 'fases', 'tabla', 'subtitulos', 'video', 'audio'];
function checkIcon(icono, key = 'icono') {
  const errs = [];
  if (!icono || typeof icono !== 'object') return [`«${key}» tiene que ser un objeto { viewBox, trazos }.`];
  const vb = String(icono.viewBox || '0 0 24 24').trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) errs.push(`«${key}.viewBox» tiene que ser "x y ancho alto", p. ej. "0 0 24 24".`);
  if (!Array.isArray(icono.trazos) || !icono.trazos.length) errs.push(`«${key}.trazos» tiene que ser una lista con al menos un trazo.`);
  else {
    if (icono.trazos.length > 60) errs.push('Máximo 60 trazos.');
    icono.trazos.forEach((t, i) => {
      const d = typeof t === 'string' ? t : t && t.d;
      if (typeof d !== 'string' || !d.trim()) errs.push(`Trazo ${i}: falta «d» (el atributo d de un <path> SVG).`);
      else if (d.length > 20000 || !PATH_D.test(d)) errs.push(`Trazo ${i}: «d» solo admite comandos de ruta SVG (M, L, C, A, Z…) y números.`);
    });
  }
  return errs;
}
/* medios (vídeos y audios) de app/medios/: { id, kind: 'video'|'audio', name?, w?, h?, dur?, file: 'medios/…' }. La app los carga desde esa carpeta */
const MEDIA_FILE_RE = /^medios\/[A-Za-z0-9_][\w.\- ()]{0,120}$/;
function mediaDiskPath(file) {
  const base = path.join(appDir(), 'app', 'medios'), f = path.resolve(base, String(file).replace(/^medios[\\/]/, ''));
  return f.startsWith(base + path.sep) ? f : null;
}
function checkMediaList(media, where = 'media') {
  const errs = [], seen = new Set();
  (Array.isArray(media) ? media : []).forEach((m, i) => {
    const w = `${where}[${i}]`;
    if (!m || typeof m !== 'object') { errs.push(`${w}: tiene que ser un objeto { id, kind, file }.`); return; }
    if (typeof m.id !== 'string' || !/^[\w-]{1,64}$/.test(m.id)) errs.push(`${w}: «id» tiene que ser un texto de letras, números, - o _ (hasta 64).`);
    else if (seen.has(m.id)) errs.push(`${w}: el id «${m.id}» está repetido.`); else seen.add(m.id);
    if (!['video', 'audio'].includes(m.kind)) errs.push(`${w}: «kind» tiene que ser video o audio.`);
    if (typeof m.file !== 'string' || !MEDIA_FILE_RE.test(m.file) || m.file.includes('..')) errs.push(`${w}: «file» tiene que ser la ruta «medios/archivo.mp4» de un archivo de la carpeta app/medios.`);
    else { const f = mediaDiskPath(m.file); if (!f || !fs.existsSync(f)) errs.push(`${w}: no existe el archivo «${m.file}» en app/medios.`); }
  });
  return errs;
}
/* una capa video/audio con «src» = "medios/archivo.mp4" registra el medio sola en la lista media (con ffprobe, si está, para su duración y tamaño) y pasa a apuntar a su id */
function mediaFromFile(file) {
  const ext = path.extname(file).toLowerCase(), id = ('m-' + libId(path.basename(file, ext))).slice(0, 48).replace(/-+$/, '');
  const m = { id, kind: AUDIO_EXT.includes(ext) ? 'audio' : 'video', name: path.basename(file), file };
  try {
    const f = mediaDiskPath(file);
    if (f && fs.existsSync(f)) {
      const r = spawnSync(findFfmpeg().ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', f], { windowsHide: true, timeout: 30000 });
      if (r.status === 0) {
        const j = JSON.parse(r.stdout.toString('utf8')), v = (j.streams || []).find(x => x.codec_type === 'video' && !(x.disposition && x.disposition.attached_pic)), dur = +j.format.duration;
        if (Number.isFinite(dur) && dur > 0) m.dur = Math.round(dur * 100) / 100;
        if (v && m.kind === 'video') { const rot = Math.abs(+((v.side_data_list || []).find(d => d.rotation !== undefined) || {}).rotation || +(v.tags && v.tags.rotate) || 0) % 180 === 90; m.w = rot ? v.height : v.width; m.h = rot ? v.width : v.height; }
      }
    }
  } catch (e) { /* sin ffprobe: la app la mide al abrir */ }
  return m;
}
function prepareMedia(layers, media) {
  const list = Array.isArray(media) ? media.map(m => (m && typeof m === 'object' ? { ...m } : m)) : [];
  const out = (Array.isArray(layers) ? layers : []).map(L => {
    if (!L || typeof L !== 'object' || typeof L.src !== 'string' || !/^medios[\\/]/.test(L.src) || !(L.type === undefined || L.type === 'video' || L.type === 'audio')) return L;
    const file = L.src.replace(/\\/g, '/');
    let m = list.find(x => x && x.file === file); if (!m) { m = mediaFromFile(file); list.push(m); }
    return { ...L, src: m.id };
  });
  return { layers: out, media: list };
}
/* Fase G: valores por defecto de la marca en las capas que Claude crea (solo lo que no indica): los textos, en Bricolage Grotesque, y los subtítulos en
   blanco, sin contorno, con sombra suave y la palabra que suena en el color de resalte del kit */
function marcaPorDefecto(capas) {
  const cian = kitMarca().colores.cianClaro;
  return capas.map(L => {
    if (!L || typeof L !== 'object') return L;
    if (L.type === 'text' && L.font === undefined) return { ...L, font: 'Bricolage Grotesque' };
    if (L.type !== 'subtitulos') return L;
    const d = { font: 'Bricolage Grotesque', fill: '#FFFFFF', strokeW: 0, upper: false, hlStyle: 'color', hlColor: cian, shadow: true, shadowColor: '#000000', shadowA: 0.6, shadowBlur: 14, shadowX: 0, shadowY: 3 };
    if (L.stroke !== undefined || (L.strokeW !== undefined && +L.strokeW > 0)) { delete d.strokeW; delete d.shadow; delete d.shadowColor; delete d.shadowA; delete d.shadowBlur; delete d.shadowX; delete d.shadowY; } // si pide contorno, lo suyo manda
    const out = { ...L }; for (const [k, v] of Object.entries(d)) if (out[k] === undefined) out[k] = v;
    return out;
  });
}
function checkLayers(capas, { motion, items, where = 'Capa', media }) {
  const errs = [];
  capas.forEach((L, i) => {
    if (!L || typeof L !== 'object') { errs.push(`${where} ${i}: tiene que ser un objeto.`); return; }
    const okTypes = where === 'Capa' ? [...LAYER_TYPES, 'timeline', 'ruta', 'elemento'] : [...LAYER_TYPES, 'ruta'];
    if (!okTypes.includes(L.type)) { errs.push(`${where} ${i}: «type» debe ser uno de ${okTypes.join(', ')}.`); return; }
    if (L.trans !== undefined && L.trans !== null && !transDe(L.trans)) errs.push(`${where} ${i}: «trans» tiene que ser { "tipo": ${TRANS_TIPOS.map(x => `"${x}"`).join(' | ')}, "dur": segundos }.`);
    if (L.type === 'video' || L.type === 'audio') {
      const m = media && typeof L.src === 'string' ? media.find(x => x && x.id === L.src) : null;
      if (!motion) errs.push(`${where} ${i}: «${L.type}» solo existe en animaciones.`);
      else if (typeof L.src !== 'string' || !L.src) errs.push(`${where} ${i}: ${L.type === 'video' ? 'el vídeo' : 'el audio'} necesita «src»: el id de un medio de la lista «media» (o la ruta «medios/archivo.mp4» de un archivo de app/medios).`);
      else if (media && !m) errs.push(`${where} ${i}: «src» "${L.src}" no está en «media». Añade { "id":"${L.src}", "kind":"${L.type}", "file":"medios/…" } a «media» o usa la ruta «medios/archivo.mp4».`);
      else if (m && L.type === 'video' && m.kind !== 'video') errs.push(`${where} ${i}: el medio «${L.src}» es un audio: un vídeo necesita un medio de vídeo.`);
      if (L.link !== undefined && (typeof L.link !== 'string' || !L.link)) errs.push(`${where} ${i}: «link» tiene que ser un texto (el mismo en el vídeo y en su audio).`);
      if (L.tapar !== undefined && (!Array.isArray(L.tapar) || !L.tapar.every(z => Array.isArray(z) && z.length === 4 && z.every(v => Number.isFinite(+v))))) errs.push(`${where} ${i}: «tapar» tiene que ser una lista de [x, y, w, h] (fracciones 0–1 del plano original).`);
    }
    if (L.type === 'subtitulos') {
      const cs = L.cues ?? L.frases;
      if (!motion) errs.push(`${where} ${i}: «subtitulos» solo existe en animaciones.`);
      else if (!Array.isArray(cs) || !cs.length) errs.push(`${where} ${i}: los subtítulos necesitan «cues»: una lista [{ "desde":0.9, "hasta":2.4, "texto":"Hola a todos", "palabras":[{"texto":"Hola","desde":0.9,"hasta":1.3}, …] }] (segundos desde el principio de la capa). Con transcribir_medio salen hechas en el .json (campo «frases»).`);
      else cs.forEach((c, k) => { if (!c || typeof c !== 'object' || !String(c.texto ?? c.text ?? '').trim() || !Number.isFinite(+(c.desde ?? c.start)) || !Number.isFinite(+(c.hasta ?? c.end))) errs.push(`${where} ${i}: cues[${k}] necesita "texto", "desde" y "hasta" (números en segundos).`); });
    }
    if (L.pista !== undefined && (!motion || !(L.type === 'audio' ? /^[Aa]\s*\d{1,2}$/ : /^[Vv]\s*\d{1,2}$/).test(String(L.pista).trim()))) errs.push(L.type === 'audio' ? `${where} ${i}: la «pista» de un audio debe ser «A1», «A2»… y solo existe en animaciones.` : `${where} ${i}: «pista» debe ser «V1», «V2»… (pista de vídeo y gráficos; V1 es la de abajo) y solo existe en animaciones.`);
    if ((L.type === 'timeline' || L.type === 'fases' || L.type === 'tabla') && !motion) errs.push(`${where} ${i}: «${L.type}» solo existe en animaciones.`);
    else if (L.type === 'timeline' && (!Array.isArray(L.points) || L.points.length < 2)) errs.push(`${where} ${i}: la línea de tiempo necesita al menos 2 puntos en «points».`);
    if (L.type === 'ruta') {
      if (!motion) errs.push(`${where} ${i}: «ruta» solo existe en animaciones.`);
      else if (typeof L.gpx !== 'string' && !(Array.isArray(L.puntos) && L.puntos.length >= 2)) errs.push(`${where} ${i}: la ruta necesita «gpx»: la ruta completa de un .gpx o .tcx (p. ej. "D:\…\ruta.gpx").`);
    }
    if (L.type === 'elemento') {
      const el = findElement(items, L.nombre);
      if (!el || el.tipo !== 'grupo') errs.push(`${where} ${i}: no hay ningún grupo «${L.nombre}» en la biblioteca. Usa listar_elementos o créalo con crear_elemento.`);
      else if (el.data.para && el.data.para !== 'ambos' && el.data.para !== (motion ? 'animacion' : 'miniatura')) errs.push(`${where} ${i}: el grupo «${L.nombre}» es solo para ${el.data.para === 'animacion' ? 'animaciones' : 'miniaturas'}.`);
      if (el && el.tipo === 'grupo' && L.campos !== undefined) {
        const ids = (el.data.campos || []).map(c => c.id);
        if (!L.campos || typeof L.campos !== 'object' || Array.isArray(L.campos)) errs.push(`${where} ${i}: «campos» tiene que ser un objeto { id: valor }. Campos de «${L.nombre}»: ${ids.join(', ') || '(ninguno)'}.`);
        else for (const k of Object.keys(L.campos)) if (!ids.includes(k)) errs.push(`${where} ${i}: «${L.nombre}» no tiene el campo «${k}». Campos: ${ids.join(', ') || '(ninguno)'}.`);
      }
    }
    if (L.type === 'shape' && L.shape && !BUILTIN_SHAPES.includes(L.shape)) {
      const el = findElement(items, L.shape);
      if (!el || el.tipo !== 'forma' || el.id !== L.shape) errs.push(`${where} ${i}: la forma «${L.shape}» no existe. Formas: ${[...BUILTIN_SHAPES, ...items.filter(it => it.tipo === 'forma').map(it => it.id)].join(', ')}. Para un dibujo nuevo, créalo con crear_elemento (tipo "forma").`);
    }
    if (L.type === 'sticker' && !L.icon) errs.push(`${where} ${i}: el sticker necesita "icon". Iconos: ${[...BUILTIN_ICONS, ...items.filter(it => it.tipo === 'icono').map(it => it.id)].join(', ')}. No hay emojis.`);
    if (L.type === 'sticker' && L.icon && !BUILTIN_ICONS.includes(L.icon)) {
      const el = findElement(items, L.icon);
      if (!el || el.tipo !== 'icono' || el.id !== L.icon) errs.push(`${where} ${i}: el icono «${L.icon}» no existe. Iconos: ${[...BUILTIN_ICONS, ...items.filter(it => it.tipo === 'icono').map(it => it.id)].join(', ')}.`);
    }
  });
  return errs;
}
/* ---------- avisos: lo que la app ignoraría sin decir nada (campos que no existen, valores no válidos) ---------- */
const SHADOW_KEYS = ['shadow', 'shadowColor', 'shadowA', 'shadowBlur', 'shadowX', 'shadowY', 'shadowSpread', 'shadowEsc'];
const BASE_KEYS = ['type', 'x', 'y', 'rot', 'opacity', 'name', 'blend', 'matte', 'pivX', 'pivY', ...SHADOW_KEYS];
/* pista de un clip en la línea de tiempo de una animación: V1, V2… (vídeo y gráficos) o A1… (audio) */
const PISTA_RE = /^[VvAa]\s*\d{1,2}$/;
/* transiciones entre dos clips seguidos de una pista (src/model/transitions.js) */
const TRANS_TIPOS = ['fundido', 'negro', 'destello', 'zoom', 'latigazo', 'empuje', 'barrido', 'circulo'];
const transDe = v => { const o = typeof v === 'string' ? { tipo: v } : v; return o && typeof o === 'object' && TRANS_TIPOS.includes(o.tipo) ? { tipo: o.tipo, ...(+o.dur > 0 ? { dur: Math.min(2, Math.max(.1, +o.dur)) } : {}) } : null; };
const MOTION_KEYS = ['start', 'end', 'inAnim', 'inDur', 'inEase', 'inAmt', 'outAnim', 'outDur', 'outEase', 'outAmt', 'idle', 'keys', 'scale', 'mblur', 'inBz', 'outBz', 'fx', 'cont', 'en', 'px', 'py', 'split', 'splitDelay', 'hlWord', 'hlColor', 'hlAt', 'hlDur', 'hlStyle', 'riseY', 'pista'];
const LAYER_KEYS = {
  text: ['text', 'font', 'weight', 'size', 'fill', 'fill2', 'grad', 'stroke', 'strokeW', 'upper', 'italic', 'lh', 'align', 'spacing', 'box', 'boxColor', 'boxPad', 'boxRadius', 'boxLines', 'boxPadX', 'boxPadY', 'boxH', 'boxDy', 'boxA', 'boxDash', 'shadows', 'hlIdxs', 'counter', 'cfmt', 'cease', 'cdur', 'cdelay', 'cdec', 'cfrom', 'cto'],
  shape: ['shape', 'w', 'h', 'fill', 'fill2', 'grad', 'fade', 'stroke', 'strokeW', 'radius', 'dash', 'gap'],
  sticker: ['size', 'fill', 'icon'],
  image: ['w', 'h', 'fh', 'hint', 'src', 'foto', 'quitarFondo', 'trans'],
  fases: ['title', 'subtitle', 'showTitle', 'highlightLast', 'orbit', 'speed', 'hold', 'outro', 'phases', 'font'],
  subtitulos: ['cues', 'frases', 'voz', 'font', 'weight', 'shadows', 'agrupa', 'fuente', 'size', 'fill', 'fill2', 'grad', 'stroke', 'strokeW', 'upper', 'italic', 'lh', 'align', 'spacing', 'box', 'boxColor', 'boxPad', 'boxRadius', 'wrapW', 'hlStyle', 'hlColor'],
  video: ['src', 'w', 'h', 'fh', 'ph', 'from', 'dur', 'vol', 'muted', 'silent', 'link', 'frame', 'zoom', 'ox', 'oy', 'file', 'fondoBorroso', 'tapar', 'trans'],
  audio: ['src', 'from', 'dur', 'vol', 'muted', 'link', 'file'],
  tabla: ['title', 'subtitle', 'colA', 'colB', 'colorA', 'colorB', 'colorOk', 'colorBad', 'unit', 'threshold', 'focus', 'summary', 'hold', 'outro', 'rows', 'font'],
};
const MACRO_KEYS = { ruta: ['type', 'gpx', 'puntos', 'alt', 'sub', 'datos', 'title', 'start', 'duration', 'x', 'y', 'w', 'h', 'color', 'colorPunto', 'perfil', 'contadores'], timeline: ['type', 'points', 'title', 'start', 'duration', 'animDur', 'y', 'x0', 'x1', 'colors', 'clock'], elemento: ['type', 'nombre', 'id', 'x', 'y', 'start', 'escala'] };
const FONTS = ['Anton', 'Bebas Neue', 'Archivo Black', 'Montserrat', 'Poppins', 'Bangers', 'Luckiest Guy', 'Permanent Marker', 'Oswald', 'Space Mono', 'Xmind', 'Bricolage Grotesque', 'Figtree', 'IBM Plex Mono', 'Nunito'];
const ENUMS = {
  inAnim: ['pop', 'fade', 'up', 'down', 'left', 'right', 'zoom', 'spin', 'drop', 'wipe', 'rise', 'type', 'draw', 'blur', 'mask', 'stretch', 'flip', 'flash', 'grow', 'slide', 'none'],
  outAnim: ['pop', 'fade', 'up', 'down', 'left', 'right', 'zoom', 'wipe', 'blur', 'mask', 'flip', 'sink', 'none'],
  inEase: ['auto', 'suave', 'expo', 'back', 'elastic', 'bounce', 'linear', 'bezier'], outEase: ['auto', 'suave', 'expo', 'back', 'elastic', 'bounce', 'linear', 'bezier'],
  blend: ['normal', 'screen', 'multiply', 'overlay', 'lighter', 'soft-light', 'color-dodge'],
  matte: ['alpha', 'inverse'], split: ['letter', 'word', 'line'], hlStyle: ['color', 'box', 'none'],
  idle: ['none', 'float', 'pulse', 'wiggle', 'sway', 'spin', 'blink'], font: FONTS, align: ['center', 'left', 'right'],
  cfmt: ['num', 'time'], cease: ['out', 'inout', 'linear'],
};
const KEY_NAMES = ['x', 'y', 'rot', 'scale', 'opacity', 'w', 'h', 'radius', 'strokeW', 'shadowX', 'shadowY', 'shadowBlur', 'shadowSpread', 'shadowA', 'chars', 'ox', 'oy', 'fill', 'stroke', 'shadowColor'], KEY_COLORS = ['fill', 'stroke', 'shadowColor'];
const COLOR_KEYS = ['fill', 'fill2', 'stroke', 'boxColor', 'shadowColor', 'bgColor', 'bg1', 'bg2'];
const SCENE_FIELDS = { motion: ['aspect', 'bg', 'dim', 'bgColor', 'dur', 'fps', 'file', 'media', 'layers', 'kit'], thumb: ['bgType', 'bg1', 'bg2', 'bgAngle', 'file', 'outSize', 'layers'] };
const BGS = ['topo', 'montana', 'lago', 'neon', 'solido', 'transparente', 'chroma', 'imagen'];
/* avisos de un objeto con campos de capa (o de cambios de una capa de tipo `type`) */
function lintFields(L, type, motion, where) {
  const out = [], ok = MACRO_KEYS[type] || [...BASE_KEYS, ...(LAYER_KEYS[type] || []), ...(motion ? MOTION_KEYS : [])];
  for (const [k, v] of Object.entries(L)) {
    if (['capa', 'eliminar'].includes(k)) continue;
    if (!ok.includes(k)) { out.push(`${where}: «${k}» no existe en ${MACRO_KEYS[type] ? 'la macro' : 'una capa'} ${type}${!motion && MOTION_KEYS.includes(k) ? ' (en miniaturas no hay tiempos)' : ''}: se ignora.`); continue; }
    if (ENUMS[k] && !ENUMS[k].includes(v)) out.push(`${where}: «${k}»: "${v}" no vale (${ENUMS[k].join(', ')}): se usa el valor por defecto.`);
    if (COLOR_KEYS.includes(k) && !/^#[0-9a-f]{6}$/i.test(String(v))) out.push(`${where}: «${k}»: "${v}" no es un color #RRGGBB: se usa el de por defecto.`);
  }
  if (type === 'text' && L.inAnim === 'draw') out.push(`${where}: "draw" dibuja formas; en un texto se ve como un barrido.`);
  if (motion && L.keys != null) {
    if (typeof L.keys !== 'object' || Array.isArray(L.keys)) out.push(`${where}: «keys» tiene que ser un objeto { "x": [...], "y": [...] }: se ignora.`);
    else for (const [p, list] of Object.entries(L.keys)) {
      if (!KEY_NAMES.includes(p)) out.push(`${where}: «keys.${p}» no existe (${KEY_NAMES.join(', ')}): se ignora.`);
      else if (!Array.isArray(list)) out.push(`${where}: «keys.${p}» tiene que ser una lista de claves: se ignora.`);
      else list.forEach((k, i) => {
        const kk = Array.isArray(k) ? { t: k[0], v: k[1], ease: k[2] } : (k || {});
        if (!Number.isFinite(+kk.t) || (KEY_COLORS.includes(p) ? !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(String(kk.v)) : !Number.isFinite(+kk.v))) out.push(`${where}: «keys.${p}[${i}]» necesita "t" y "v" numéricos: se ignora.`);
        if (kk.ease != null && !['suave', 'linear', 'expo', 'back', 'hold', 'bezier'].includes(kk.ease)) out.push(`${where}: «keys.${p}[${i}].ease»: "${kk.ease}" no vale: se usa suave.`);
      });
    }
  }
  return out;
}
function lintScene(escena, motion) {
  const out = [];
  for (const k of Object.keys(escena || {})) if (!SCENE_FIELDS[motion ? 'motion' : 'thumb'].includes(k)) out.push(`escena: «${k}» no existe en ${motion ? 'una animación' : 'una miniatura'}: se ignora.`);
  if (motion && escena.bg && !BGS.includes(escena.bg)) out.push(`escena: «bg»: "${escena.bg}" no vale (${BGS.join(', ')}).`);
  (escena.layers || []).forEach((L, i) => { if (L && typeof L === 'object') out.push(...lintFields(L, L.type, motion, `Capa ${i} (${L.type})`)); });
  return out;
}
/* trazos de una forma o un icono */
function lintTrazos(obj, tipo) {
  const out = [], ok = tipo === 'forma' ? ['d', 'relleno', 'grosor', 'ahusado'] : ['d', 'relleno', 'grosor'];
  for (const k of Object.keys(obj || {})) if (!['viewBox', 'trazos'].includes(k)) out.push(`${tipo}: «${k}» no existe (solo viewBox y trazos): se ignora.`);
  ((obj && obj.trazos) || []).forEach((t, i) => {
    if (!t || typeof t !== 'object') return;
    for (const k of Object.keys(t)) if (!ok.includes(k)) out.push(`Trazo ${i}: «${k}» no existe${k === 'ahusado' ? ' en un icono (solo en formas)' : ''}: se ignora.`);
    const a = t.ahusado;
    if (a !== undefined && !(Array.isArray(a) ? a.length >= 2 && a.every(v => Number.isFinite(+v)) : a && Number.isFinite(+a.inicio) && Number.isFinite(+a.fin)))
      out.push(`Trazo ${i}: «ahusado» tiene que ser {"inicio":n,"fin":n} o una lista de 2 o más números: se ignora.`);
  });
  return out;
}
const withWarnings = (text, warns) => (warns.length ? `${text}\n\nAvisos (no impiden el resultado, pero esto se ignora):\n- ${warns.slice(0, 25).join('\n- ')}${warns.length > 25 ? `\n- … y ${warns.length - 25} más` : ''}` : text);

/* campos editables de un grupo (J.4): se comprueban contra las capas y se guardan limpios */
const CAMPO_PROPS = { texto: ['text'], imagen: ['src'], color: ['fill', 'stroke', 'shadowColor', 'boxColor'] };
function checkCampos(raw, capas) {
  let campos = raw; if (typeof campos === 'string') { try { campos = JSON.parse(campos); } catch (e) { throw new Error('«campos» no es un JSON válido.'); } }
  if (!Array.isArray(campos)) throw new Error('«campos» tiene que ser una lista [{ "id":"nombre", "etiqueta":"Nombre del canal", "tipo":"texto"|"imagen"|"color", "capa":"nombre de una capa del grupo", "valor":"…" }].');
  if (campos.length > 12) throw new Error('Un grupo admite como máximo 12 campos.');
  const refOk = r => (typeof r === 'number' ? Number.isInteger(r) && r >= 0 && r < capas.length : typeof r === 'string' && (/^\d+$/.test(r) ? +r < capas.length : capas.some(L => L && String(L.name || '').toLowerCase() === r.toLowerCase())));
  const seen = new Set(), out = [], errs = [];
  campos.forEach((c, i) => {
    if (!c || typeof c !== 'object') return errs.push(`campos[${i}] no es un objeto.`);
    if (!/^[\w-]{1,30}$/.test(String(c.id ?? ''))) errs.push(`campos[${i}]: «id» son letras, números y guiones (máx. 30).`);
    else if (seen.has(c.id)) errs.push(`campos[${i}]: el id «${c.id}» está repetido.`);
    seen.add(c.id);
    if (!CAMPO_PROPS[c.tipo]) return errs.push(`campos[${i}]: «tipo» tiene que ser "texto", "imagen" o "color".`);
    if (c.prop !== undefined && !CAMPO_PROPS[c.tipo].includes(c.prop)) errs.push(`campos[${i}]: para un campo de tipo ${c.tipo}, «prop» es ${CAMPO_PROPS[c.tipo].join(' o ')}.`);
    const refs = Array.isArray(c.capa) ? c.capa : [c.capa];
    if (!refs.length || !refs.every(refOk)) errs.push(`campos[${i}]: «capa» tiene que ser el nombre (o el número) de una capa del grupo, o una lista de ellos. Pon «name» a las capas para poder señalarlas.`);
    if (c.inicial !== undefined && !(c.tipo === 'texto' && [].concat(c.inicial).every(refOk))) errs.push(`campos[${i}]: «inicial» (la capa que recibe la primera letra) solo vale en un campo de texto y tiene que ser una capa del grupo.`);
    out.push({ id: String(c.id), etiqueta: String(c.etiqueta ?? c.id).slice(0, 60), tipo: c.tipo, ...(c.prop ? { prop: c.prop } : {}), capa: c.capa, ...(c.valor !== undefined ? { valor: String(c.valor).slice(0, 400) } : {}), ...(c.inicial !== undefined ? { inicial: c.inicial } : {}) });
  });
  if (errs.length) throw new Error('Los campos tienen errores:\n- ' + errs.join('\n- '));
  return out;
}
function createElement(args) {
  const tipo = args.tipo, nombre = String(args.nombre || '').trim().slice(0, 60), id = libId(nombre);
  if (!['icono', 'forma', 'grupo'].includes(tipo)) throw new Error('«tipo» tiene que ser "icono", "forma" o "grupo".');
  if (!id) throw new Error('Falta «nombre» (con alguna letra o número).');
  if (tipo === 'icono' && RESERVED_ICONS.includes(id)) throw new Error(`«${id}» ya es un icono de la app: elige otro nombre.`);
  if (tipo === 'forma' && BUILTIN_SHAPES.includes(id)) throw new Error(`«${id}» ya es una forma de la app: elige otro nombre.`);
  const items = readLibrary(), prev = findElement(items, nombre);
  if (prev && prev.tipo !== tipo) throw new Error(`Ya hay un ${prev.tipo} llamado «${prev.data.nombre}». Elige otro nombre o bórralo antes.`);
  const data = { id, tipo, nombre, descripcion: String(args.descripcion || '').slice(0, 300), actualizado: new Date().toISOString() };
  if (tipo === 'icono') {
    const errs = checkIcon(args.icono); if (errs.length) throw new Error('El icono tiene errores:\n- ' + errs.join('\n- '));
    data.icono = { viewBox: args.icono.viewBox || '0 0 24 24', trazos: args.icono.trazos };
  } else if (tipo === 'forma') {
    const errs = checkIcon(args.forma, 'forma'); if (errs.length) throw new Error('La forma tiene errores:\n- ' + errs.join('\n- '));
    data.forma = { viewBox: args.forma.viewBox || '0 0 24 24', trazos: args.forma.trazos };
  } else {
    let capas = args.capas; if (typeof capas === 'string') { try { capas = JSON.parse(capas); } catch (e) { throw new Error('«capas» no es un JSON válido.'); } }
    if (!Array.isArray(capas) || !capas.length) throw new Error('«capas» tiene que ser una lista con al menos una capa.');
    if (capas.length > 150) throw new Error('Un grupo admite como máximo 150 capas.');
    const para = ['animacion', 'miniatura', 'ambos'].includes(args.para) ? args.para : 'ambos';
    const errs = checkLayers(capas, { motion: para !== 'miniatura', items, where: 'Capa del grupo' });
    if (errs.length) throw new Error('El grupo tiene errores:\n- ' + errs.join('\n- '));
    const imagenes = args.imagenes && typeof args.imagenes === 'object' ? Object.fromEntries(Object.entries(args.imagenes).slice(0, 8).filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && typeof v === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= 900000)) : {};
    const campos = args.campos !== undefined && args.campos !== null ? checkCampos(args.campos, capas) : [];
    Object.assign(data, { para, capas }, campos.length ? { campos } : {}, Object.keys(imagenes).length ? { imagenes } : {}, ['9:16', '1:1', '4:5'].includes(args.lienzo) ? { lienzo: args.lienzo } : {}, args.ancla && Number.isFinite(+args.ancla.x) && Number.isFinite(+args.ancla.y) ? { ancla: { x: +args.ancla.x, y: +args.ancla.y } } : {});
  }
  const dir = libDir(); fs.mkdirSync(dir, { recursive: true });
  const file = `${id}.json`, body = JSON.stringify(data, null, 1);
  if (body.length > 1_200_000) throw new Error('El elemento es demasiado grande (máximo 1,2 MB).');
  writeAtomic(path.join(dir, file), body);
  const rest = items.filter(it => it.id !== id);
  saveLibraryIndex(dir, [...rest, { id, file, tipo, nombre, descripcion: data.descripcion, actualizado: data.actualizado }]);
  const avisos = tipo === 'grupo'
    ? data.capas.flatMap((L, i) => (L && typeof L === 'object' ? lintFields(L, L.type, data.para !== 'miniatura', `Capa del grupo ${i} (${L.type})`) : []))
    : lintTrazos(args[tipo], tipo); // lo que mandó Claude, antes de quedarse solo con viewBox y trazos
  return { id, actualizado: !!prev, avisos };
}
function deleteElement(nombre) {
  const items = readLibrary(), el = findElement(items, nombre);
  if (!el) throw new Error(`No hay ningún elemento «${nombre}» en la biblioteca.`);
  const dir = libDir();
  saveLibraryIndex(dir, items.filter(it => it.id !== el.id));
  try { fs.unlinkSync(path.join(dir, el.file)); } catch (e) {}
  return el;
}
const camposUso = it => ((it.data.campos || []).length ? `,"campos":{${it.data.campos.map(c => `"${c.id}":${c.tipo === 'imagen' ? '"<clave de foto>"' : JSON.stringify(c.valor ?? '')}`).join(',')}}` : '');
const usage = it => (it.tipo === 'icono'
  ? `sticker: {"type":"sticker","icon":"${it.id}","fill":"#22D3C5"}`
  : it.tipo === 'forma'
  ? `una sola capa: {"type":"shape","shape":"${it.id}","w":600,"h":120,"fill":"#FFD400","strokeW":14,"inAnim":"draw","inDur":1.2}`
  : `{"type":"elemento","nombre":"${it.id}","x":${it.data.lienzo === '9:16' ? '540,"y":960' : '960,"y":540'}${it.data.para === 'miniatura' ? '' : ',"start":1'}${camposUso(it)}} (${it.data.para === 'ambos' ? 'animaciones y miniaturas' : it.data.para === 'animacion' ? 'solo animaciones' : 'solo miniaturas'}; ${(it.data.capas || []).length} capas)`);
function libraryText() {
  const items = readLibrary();
  if (!items.length) return 'La biblioteca está vacía. Crea iconos o grupos con crear_elemento.';
  return items.map(it => `- «${it.data.nombre}» (${it.tipo}, id "${it.id}")${it.data.descripcion ? ': ' + it.data.descripcion : ''}\n  Uso → ${usage(it)}`).join('\n');
}

/* ---------- proyectos de la app (la app deja la lista en inbox/proyectos.json al abrirse y al cambiar algo) ---------- */
const readProjects = () => readJson(path.join(appDir(), 'app', 'inbox', 'proyectos.json'), null);
/* ordenar_carpetas: orden «carpetas» de la bandeja. Solo se manda si la app abierta la entiende (lo dice su lista, «ordenes»):
   una versión antigua tomaría la orden por una escena y crearía un proyecto vacío */
function ordenarCarpetas(args) {
  const lista = Array.isArray(args.asignar) ? args.asignar : [];
  if (!lista.length) throw new Error('Falta «asignar»: [{ "nombre": "…", "carpeta": "…" }].');
  const data = readProjects();
  if (!data || !Array.isArray(data.ordenes) || !data.ordenes.includes('carpetas')) throw new Error('La versión de Beagu Studio que está abierta todavía no sabe ordenar en carpetas: pide a {{autor}} que la recargue (F5) y vuelve a probar.');
  const hay = new Set((data.proyectos || []).map(p => p.tipo + '|' + p.nombre)), avisos = [], asignar = [];
  for (const a of lista) {
    if (!a || typeof a !== 'object') continue;
    const nombre = String(a.nombre || '').slice(0, 80), modulo = a.tipo === 'miniatura' ? 'miniatura' : 'animacion', carpeta = carpetaGaleria(a.carpeta);
    if (!nombre.trim()) continue;
    if (!hay.has(modulo + '|' + nombre)) avisos.push(`No está en la lista de proyectos: «${nombre}» (${modulo}). Comprueba el nombre exacto con listar_proyectos.`);
    asignar.push({ modulo, nombre, carpeta });
  }
  if (!asignar.length) throw new Error('Ningún proyecto con nombre en «asignar».');
  writeInbox('carpetas', 'Ordenar en carpetas', null, { asignar });
  const porCarpeta = {}; for (const a of asignar) { const c = a.carpeta || 'Sin carpeta'; porCarpeta[c] = (porCarpeta[c] || 0) + 1; }
  return withWarnings(`Orden enviada: la app pondrá ${asignar.length} proyecto${asignar.length === 1 ? '' : 's'} en carpetas en cuanto esté abierta (${Object.entries(porCarpeta).map(([c, n]) => `«${c}»: ${n}`).join(', ')}). Solo cambia la carpeta, nunca el contenido ni la fecha; vale también para los hechos a mano. Compruébalo con listar_proyectos.`, avisos);
}
const secs = v => (Number.isFinite(v) ? String(Math.round(v * 10) / 10).replace('.', ',') : '?');
function projectsText() {
  const data = readProjects();
  if (!data || !Array.isArray(data.proyectos)) return 'Todavía no hay lista de proyectos: se crea cuando se abre Beagu Studio (desde el icono del escritorio).';
  // las de Claude llevan sus capas (posición, tipo, nombre y tiempos): es como se nombran en editar_animacion
  const capas = p => (p.capas || []).map(L => `\n    ${L.i} ${L.tipo} «${L.nombre}»${L.pista ? ` [${L.pista}]` : ''}${L.start !== undefined ? ` ${secs(L.start)}–${secs(L.end)} s` : ''}`).join('');
  const fila = p => `- «${p.nombre}» (${p.tipo}${p.deClaude ? `, creada por Claude${p.dur ? `, ${secs(p.dur)} s` : ''}` : ''}${p.carpeta ? `; carpeta «${p.carpeta}»` : ''}; cambiada ${String(p.actualizado || '').slice(0, 16).replace('T', ' ')})${capas(p)}`;
  const an = data.proyectos.filter(p => p.tipo === 'animacion'), mi = data.proyectos.filter(p => p.tipo === 'miniatura');
  return `Lista de la última vez que la app estuvo abierta (${String(data.actualizado || '').slice(0, 16).replace('T', ' ')}).\n` +
    `Animaciones (${an.length}):\n${an.map(fila).join('\n') || '- ninguna'}\nMiniaturas (${mi.length}):\n${mi.map(fila).join('\n') || '- ninguna'}\n` +
    'Las de Claude se pueden editar, sustituir (creando otra con el mismo nombre) o borrar; las hechas a mano se leen con leer_proyecto, se ven con ver_proyecto y se editan con editar_animacion (la app hace antes una copia de seguridad), pero no se borran.';
}
/* orden «editar»: comprueba lo que se puede comprobar con la última lista de proyectos y la deja en la bandeja */
function editProject(args) {
  const nombre = String(args.nombre || '').slice(0, 80), motion = args.tipo !== 'miniatura';
  if (!nombre.trim()) throw new Error('Falta «nombre».');
  const capas = Array.isArray(args.capas) ? args.capas : [], nuevas = Array.isArray(args.nuevas) ? args.nuevas : [], escena = args.escena && typeof args.escena === 'object' ? args.escena : null;
  let media = Array.isArray(args.media) ? args.media : [];
  // subtitular_pista (Fase I.3): la app subtitula esa pista con la misma lógica que su botón «Subtitular pista» (transcripciones guardadas de cada medio; transcribe solo lo que falte)
  const subPista = args.subtitular_pista != null && String(args.subtitular_pista).trim() ? String(args.subtitular_pista).trim().toUpperCase().replace(/\s+/g, '') : null;
  if (!capas.length && !nuevas.length && !escena && !subPista) throw new Error('No hay nada que cambiar: usa «escena», «capas», «nuevas» o «subtitular_pista».');
  const errs = [], avisos = [];
  if (subPista && (!motion || !PISTA_RE.test(subPista))) errs.push('subtitular_pista debe ser el nombre de una pista de una animación: «A1», «A2»… (audio) o «V1»… y solo existe en animaciones.');
  if (motion) { const pm = prepareMedia(nuevas, media), pc = prepareMedia(capas, pm.media); nuevas.splice(0, nuevas.length, ...pm.layers); capas.splice(0, capas.length, ...pc.layers); media = pc.media; errs.push(...checkMediaList(media)); }
  else if (media.length) avisos.push('media: solo existe en animaciones: se ignora.');
  capas.forEach((ch, i) => { if (!ch || typeof ch !== 'object' || ch.capa === undefined) errs.push(`capas[${i}]: falta «capa» (su nombre o su número).`); else if (ch.pista !== undefined && (!motion || !PISTA_RE.test(String(ch.pista).trim()))) errs.push(`capas[${i}]: «pista» debe ser «V1», «V2»… (vídeo y gráficos) o «A1», «A2»… (audio) y solo existe en animaciones.`); });
  if (motion && nuevas.length) nuevas.splice(0, nuevas.length, ...prepararRutas(nuevas, errs, 'Capa nueva'));
  if (nuevas.length) errs.push(...checkLayers(nuevas, { motion, items: readLibrary(), where: 'Capa nueva', media: null }));
  if (errs.length) throw new Error('La edición tiene errores:\n- ' + errs.join('\n- '));
  const p = ((readProjects() || {}).proyectos || []).find(x => x.nombre === nombre && x.tipo === (motion ? 'animacion' : 'miniatura'));
  // O.9 (F-30): también se editan los del usuario; la app hace antes una copia de seguridad. Sus capas se leen de la última copia (la lista de proyectos solo trae las de Claude)
  const aMano = !!(p && !p.deClaude);
  let pcapas = p && p.capas;
  if (aMano) {
    let rc = null; try { rc = proyectoDeCopia(nombre, motion ? 'animacion' : 'miniatura'); } catch (e) { /* sin copia: se edita igual, sin comprobar los nombres de capa */ }
    pcapas = rc ? capasDeDoc(rc.rec.doc) : null;
    avisos.push(`«${nombre}» la hizo {{autor}} a mano: la app guardará antes una copia de seguridad (copias/) y después aplicará los cambios.${rc ? (Date.parse(p.actualizado) > rc.copia.fecha + 60000 ? ' Ojo: la última copia es anterior a sus últimos cambios, y los números de capa pueden no coincidir (compruébalos con leer_proyecto).' : '') : ' No hay copia donde comprobar sus capas: revisa los nombres con leer_proyecto.'}`);
  }
  if (!p) avisos.push(`«${nombre}» no está en la última lista de proyectos (puede que la app no se haya abierto desde que se creó). Si no existe, la orden no hará nada.`);
  if (escena) avisos.push(...Object.keys(escena).filter(k => !SCENE_FIELDS[motion ? 'motion' : 'thumb'].includes(k) || k === 'layers' || k === 'media').map(k => `escena: «${k}» no se puede cambiar: se ignora.`));
  capas.forEach((ch, i) => {
    const hits = pcapas ? pcapas.filter(L => (typeof ch.capa === 'number' || /^\d+$/.test(String(ch.capa)) ? L.i === +ch.capa : L.nombre.toLowerCase() === String(ch.capa).toLowerCase())) : null;
    if (hits && !hits.length) avisos.push(`capas[${i}]: no hay ninguna capa «${ch.capa}» (mira sus capas con listar_proyectos).`);
    if (hits && hits.length > 1) avisos.push(`capas[${i}]: hay ${hits.length} capas «${ch.capa}»: se cambian todas (usa su número para cambiar solo una).`);
    if (hits && hits.length && !ch.eliminar) avisos.push(...lintFields(ch, hits[0].tipo, motion, `capas[${i}] (${hits[0].tipo})`));
  });
  nuevas.forEach((L, i) => { if (L && typeof L === 'object') avisos.push(...lintFields(L, L.type, motion, `Capa nueva ${i} (${L.type})`)); });
  if (subPista && pcapas) { // lo que se sabe de las pistas por la lista de proyectos
    const enPista = pcapas.filter(L => String(L.pista || '').toUpperCase() === subPista && (L.tipo === 'audio' || L.tipo === 'video'));
    if (!enPista.length) avisos.push(`subtitular_pista: en la última lista de proyectos no hay clips de audio ni de vídeo en la pista ${subPista} de «${nombre}» (pistas con clips: ${[...new Set(pcapas.filter(L => L.pista && (L.tipo === 'audio' || L.tipo === 'video')).map(L => L.pista))].join(', ') || 'ninguna'}).`);
  }
  writeInbox('editar', nombre, null, { modulo: motion ? 'animacion' : 'miniatura', ...(aMano ? { aMano: true } : {}), cambios: { ...(escena ? { escena } : {}), ...(motion && media.length ? { media } : {}), ...(subPista ? { subtitular: { pista: subPista, idioma: /^[a-z]{2,3}$|^auto$/.test(String(args.idioma || '')) ? String(args.idioma) : 'es' } } : {}), capas, nuevas } });
  if (subPista && !capas.length && !nuevas.length && !escena) return withWarnings(`Orden enviada: la app subtitulará la pista ${subPista} de «${nombre}» en cuanto esté abierta. Usa las transcripciones guardadas de cada medio (las mismas que el panel «Medios» y transcribir_medio) y transcribe SOLO el trozo que falte (tarda más o menos lo que dure ese trozo; se ve el avance en el panel «Medios»). Los tiempos siguen los cortes del montaje y salen en UNA capa «Subtítulos de ${subPista}» que recuerda su pista (el botón «Actualizar subtítulos» la recalcula si {{autor}} mueve clips). Al acabar sale un aviso en la app; compruébalo con listar_proyectos y ver_escena.`, avisos);
  return withWarnings(`Orden enviada: la app editará «${nombre}» en cuanto esté abierta (solo lo indicado; lo demás no cambia). Comprueba el resultado con listar_proyectos.${subPista ? ` Después subtitulará la pista ${subPista} (ver subtitular_pista).` : ''}`, avisos);
}

/* ---------- vista previa (ver_escena) ----------
   Sirve la app compilada (app/dist) y la biblioteca en un puerto local, abre vista.html en un navegador sin ventana
   (Brave, Chrome o Edge; o el de BEAGU_NAVEGADOR) y recibe de la página la imagen ya pintada con el motor de la app. */
const http = require('http');
const { spawn } = require('child_process');
/* navegadores instalados, por orden de preferencia (BEAGU_NAVEGADOR el primero) */
function findBrowsers() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', la = process.env.LOCALAPPDATA || '';
  const c = [
    path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'), path.join(la, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(la, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ];
  try { const core = path.join(pf86, 'Microsoft', 'EdgeCore'); for (const v of fs.readdirSync(core).sort().reverse()) c.push(path.join(core, v, 'msedge.exe')); } catch (e) {}
  if (process.env.BEAGU_NAVEGADOR) c.unshift(process.env.BEAGU_NAVEGADOR);
  return c.filter(p => { try { return fs.existsSync(p); } catch (e) { return false; } });
}
const findBrowser = () => findBrowsers()[0] || null;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
/* escena para ver un elemento de la biblioteca por sí solo */
function elementScene(it) {
  if (it.tipo === 'forma') {
    const [, , vw, vh] = String(it.data.forma.viewBox || '0 0 24 24').trim().split(/[\s,]+/).map(Number), r = vh / vw;
    const w = r > .5 ? 600 / r : 1400, h = w * r;
    return { tipo: 'animacion', escena: { bg: 'solido', bgColor: '#12232B', dur: 3, layers: [{ type: 'shape', shape: it.id, w, h, fill: '#FFD400', strokeW: 14, inAnim: 'draw', inDur: 1.6, start: .2 }] }, tiempos: [.5, .9, 1.3, 2] };
  }
  if (it.tipo === 'icono') return { tipo: 'animacion', escena: { bg: 'solido', bgColor: '#12232B', dur: 2, layers: [{ type: 'sticker', icon: it.id, size: 520, fill: '#1F7A4D', inAnim: 'none' }] }, tiempos: [1] };
  return { tipo: it.data.para === 'miniatura' ? 'miniatura' : 'animacion', escena: { bg: 'topo', layers: [{ type: 'elemento', nombre: it.id }] }, tiempos: [.5, 1.5, 3] };
}
function preview(args) {
  return new Promise((resolve, reject) => {
    const dir = appDir(), dist = path.join(dir, 'app', 'dist'), lib = path.join(dir, 'app', 'biblioteca');
    if (!fs.existsSync(path.join(dist, 'vista.html'))) return reject(new Error('Falta compilar Beagu Studio con la vista previa (en la carpeta app: npm run build).'));
    let req;
    if (args.elemento) {
      const it = findElement(readLibrary(), args.elemento);
      if (!it) return reject(new Error(`No hay ningún elemento «${args.elemento}» en la biblioteca.`));
      req = elementScene(it);
    } else {
      let escena = args.escena; if (typeof escena === 'string') { try { escena = JSON.parse(escena); } catch (e) { return reject(new Error('«escena» no es un JSON válido.')); } }
      const motion = args.tipo !== 'miniatura';
      const errs = !escena || !Array.isArray(escena.layers) ? ['«escena.layers» tiene que ser una lista.'] : args.sinComprobar ? [] : checkLayers(escena.layers, { motion, items: readLibrary() });
      if (errs.length) return reject(new Error('La escena tiene errores:\n- ' + errs.join('\n- ')));
      req = { tipo: motion ? 'animacion' : 'miniatura', escena, tiempos: Array.isArray(args.tiempos) ? args.tiempos : null, ...(args.exportar ? { exportar: true, variantes: args.variantes || [], variante: args.variante | 0 } : {}) };
    }
    const browsers = findBrowsers();
    if (!browsers.length) return reject(new Error('No encuentro Brave, Chrome ni Edge para hacer la vista previa (o indica uno con BEAGU_NAVEGADOR).'));
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-vista-'));
    let proc = null, done = false;
    const finish = (err, val) => {
      if (done) return; done = true; clearTimeout(timer);
      try { proc && proc.kill(); } catch (e) {}
      server.close(); setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {} }, 1500);
      err ? reject(err) : resolve(val);
    };
    const server = http.createServer((q, s) => {
      const rel = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/+/, '');
      if (q.method === 'POST' && rel === 'resultado') {
        const chunks = []; q.on('data', d => chunks.push(d)); q.on('end', () => {
          s.writeHead(204).end(); const body = Buffer.concat(chunks);
          if (String(q.headers['content-type']).startsWith('image/')) finish(null, { image: body.toString('base64'), bytes: body.length, dur: +q.headers['x-duracion'], capas: +q.headers['x-capas'], calidad: +q.headers['x-calidad'] || null });
          else finish(new Error(body.toString('utf8')));
        }); return;
      }
      if (rel === 'ajustes.js') { let t = ''; try { t = servidorMod('ajustes.cjs').paraLaPagina(path.join(appDir(), 'app')); } catch (e) { /* una app sin ajustes */ } s.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(t); return; }
      if (rel === 'vista.json') { s.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(req)); return; }
      const base = rel.startsWith('biblioteca/') ? path.dirname(lib) : dist, file = path.normalize(path.join(base, rel || 'vista.html'));
      if (!file.startsWith(base + path.sep)) { s.writeHead(403).end(); return; }
      fs.readFile(file, (e, data) => { if (e) s.writeHead(404).end(); else s.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' }).end(data); });
    });
    const timer = setTimeout(() => finish(new Error('La vista previa ha tardado demasiado (más de 40 s).')), 40000);
    server.listen(0, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}/vista.html`;
      // si un navegador no arranca, se prueba el siguiente
      const launch = i => {
        if (i >= browsers.length) return finish(new Error('No se ha podido abrir ningún navegador para la vista previa (probados: ' + browsers.join(', ') + ').'));
        try { proc = spawn(browsers[i], ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--mute-audio', `--user-data-dir=${profile}`, '--window-size=1280,800', url], { stdio: 'ignore' }); }
        catch (e) { return launch(i + 1); }
        proc.on('error', () => launch(i + 1));
      };
      launch(0);
    });
  });
}

/* ---------- exportar_miniatura: el JPG de una miniatura (y de sus variantes A/B/C) sin abrir la app ----------
   Pinta con el mismo motor sin cabeza que ver_escena (vista.html con "exportar") a 1280×720 y baja la calidad del JPG hasta que pese menos de 2 MB, igual que
   «Exportar» de Miniaturas. Escribe AAAA-MM_tema_miniatura_A.jpg (_B, _C) en BEAGU_MINIATURAS_DIR o, por defecto, en app/exportados/miniaturas/. */
const miniaturasDir = () => (process.env.BEAGU_MINIATURAS_DIR ? path.resolve(process.env.BEAGU_MINIATURAS_DIR) : path.join(appDir(), 'app', 'exportados', 'miniaturas'));
/* AAAA-MM_tema_miniatura_A.jpg (como autoFileName de la app + la letra de la variante) */
function nombreMiniatura(tema, letra, fecha = new Date()) {
  const s = libId(tema), mes = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
  return [mes, s === 'miniatura' ? '' : s, 'miniatura', letra].filter(Boolean).join('_') + '.jpg';
}
/* los cambios de cada variante de crear_miniatura: errores (impiden crearla) y avisos */
function checkVariantes(variantes) {
  const errs = [], avisos = [];
  if (variantes === undefined || variantes === null) return { lista: [], errs, avisos };
  if (typeof variantes === 'string') { try { variantes = JSON.parse(variantes); } catch (e) { return { lista: [], errs: ['«variantes» no es un JSON válido.'], avisos }; } }
  if (!Array.isArray(variantes)) return { lista: [], errs: ['«variantes» tiene que ser una lista de cambios: [{ "escena": {…}, "capas": [{ "capa": "TITULAR", "text": "…" }] }, …] (hasta 2: B y C).'], avisos };
  if (variantes.length > 2) errs.push('«variantes»: solo caben 3 miniaturas (A es la escena y B y C son las variantes): máximo 2.');
  const lista = variantes.slice(0, 2);
  lista.forEach((v, i) => {
    const w = `variantes[${i}]`;
    if (!v || typeof v !== 'object' || Array.isArray(v)) { errs.push(`${w}: tiene que ser un objeto de cambios.`); return; }
    for (const k of Object.keys(v)) if (!['escena', 'capas', 'nuevas', ...SCENE_FIELDS.thumb.filter(f => f !== 'layers' && f !== 'file')].includes(k)) avisos.push(`${w}: «${k}» no existe (usa escena, capas, nuevas o campos de la escena como bg1): se ignora.`);
    if (v.capas !== undefined && !Array.isArray(v.capas)) errs.push(`${w}: «capas» tiene que ser una lista [{ "capa": nombre o número, …cambios }].`);
    else (v.capas || []).forEach((c, j) => { if (!c || typeof c !== 'object' || c.capa === undefined) errs.push(`${w}.capas[${j}]: necesita «capa» (el nombre o el número de la capa de la escena).`); });
    if (v.nuevas !== undefined && !Array.isArray(v.nuevas)) errs.push(`${w}: «nuevas» tiene que ser una lista de capas.`);
    else if (v.nuevas) errs.push(...checkLayers(v.nuevas, { motion: false, items: readLibrary(), where: `${w}.nuevas` }));
  });
  return { lista, errs, avisos };
}
/* la última miniatura de Claude con ese nombre que está en la bandeja (escena y variantes tal como se enviaron: lo que el usuario retoque en la app no está aquí) */
function miniaturaEnviada(nombre) {
  const inbox = path.join(appDir(), 'app', 'inbox'), idx = readJson(path.join(inbox, 'index.json'), { items: [] });
  const it = [...(idx.items || [])].reverse().find(x => x && x.tipo === 'miniatura' && x.nombre === nombre && /^[\w\-.]+\.json$/.test(x.file || ''));
  const data = it ? readJson(path.join(inbox, it.file), null) : null;
  return data && data.escena ? { escena: data.escena, variantes: data.variantes || [] } : null;
}
async function exportMiniatura(args) {
  let escena = args.escena, variantes = args.variantes, nombre = args.nombre ? String(args.nombre).slice(0, 80) : '';
  if (typeof escena === 'string') { try { escena = JSON.parse(escena); } catch (e) { throw new Error('«escena» no es un JSON válido.'); } }
  const avisos = [];
  if (!escena) {
    if (!nombre) throw new Error('Indica «nombre» (una miniatura que creó Claude con crear_miniatura) o una «escena» de miniatura.');
    const f = miniaturaEnviada(nombre);
    if (!f) throw new Error(`No encuentro en la bandeja ninguna miniatura de Claude llamada «${nombre}» (la bandeja guarda las últimas 60 escenas). Pásala en «escena».`);
    escena = f.escena; if (variantes === undefined) variantes = f.variantes;
    avisos.push('Se exporta la miniatura tal como la envió Claude: los retoques que {{autor}} haya hecho después en la app no están en el archivo (para eso, «Exportar» en la app).');
  }
  if (!escena || typeof escena !== 'object' || !Array.isArray(escena.layers) || !escena.layers.length) throw new Error('«escena.layers» tiene que ser una lista con al menos una capa.');
  const errs = checkLayers(escena.layers, { motion: false, items: readLibrary() }), v = checkVariantes(variantes);
  errs.push(...v.errs);
  if (errs.length) throw new Error('La miniatura tiene errores:\n- ' + errs.join('\n- '));
  avisos.push(...lintScene(escena, false), ...v.avisos);
  const letras = ['A', 'B', 'C'].slice(0, 1 + v.lista.length);
  let cuales = letras;
  if (args.cuales !== undefined && args.cuales !== 'todas') {
    cuales = (Array.isArray(args.cuales) ? args.cuales : [args.cuales]).map(x => String(x).trim().toUpperCase());
    const mal = cuales.filter(x => !letras.includes(x));
    if (mal.length || !cuales.length) throw new Error(`«cuales» tiene que ser una lista con ${letras.map(l => `"${l}"`).join(', ')} (hay ${letras.length} miniatura${letras.length === 1 ? '' : 's'}).`);
  }
  const dc = destinoCanal(args, 'miniatura', { env: 'BEAGU_MINIATURAS_DIR' }), dir = dc.dir || miniaturasDir(); fs.mkdirSync(dir, { recursive: true }); // O.11: 05 Miniaturas del vídeo activo
  if (dc.nota) avisos.push(dc.nota);
  const tema = String(args.tema || nombre || (dc.video ? dc.video.tema : '') || (escena.file ? String(escena.file) : '') || 'miniatura'), hechas = [];
  for (const l of cuales) {
    const r = await preview({ escena, tipo: 'miniatura', exportar: true, variantes: v.lista, variante: letras.indexOf(l) });
    const file = path.join(dir, nombreMiniatura(tema, l)), existia = fs.existsSync(file);
    fs.writeFileSync(file, Buffer.from(r.image, 'base64'));
    hechas.push(`${file} — ${(r.bytes / 1048576).toFixed(2).replace('.', ',')} MB, JPG calidad ${r.calidad ? Math.round(r.calidad * 100) : '?'} %${existia ? ' (sustituye al que había)' : ''}`);
  }
  return withWarnings(`Miniatura${hechas.length === 1 ? '' : 's'} exportada${hechas.length === 1 ? '' : 's'} (1280×720, menos de 2 MB, lista${hechas.length === 1 ? '' : 's'} para subir a YouTube) en ${dir}:\n- ${hechas.join('\n- ')}\nLas fotos de {{autor}} (capas «image» sin foto) salen vacías: el archivo es de lo que Claude pintó. Para comparar antes, ver_escena({ "tipo":"miniatura", … }).`, avisos);
}

/* ---------- shorts con ffmpeg (analizar_video, ver_short, montar_short) ----------
   Busca ffmpeg en BEAGU_FFMPEG, en el PATH o en la carpeta de winget (Claude Desktop arranca el conector con su
   propio PATH). Solo lee el vídeo indicado (y su transcripción), solo escribe en Vídeos\Shorts\ y en la carpeta
   temporal, y no borra nada que no haya creado él. */
const { spawnSync } = require('child_process');
const SW = 1080, SH = 1920;            // short vertical
/* Zona que tapa la interfaz de cada plataforma (fracciones del alto/ancho del short): arriba y abajo en todo el ancho, y la columna
   de botones a la derecha, que solo ocupa desde «derechaDesde» (fracción del alto) hasta donde empieza la franja de abajo.
   - youtube (Shorts): el título y el canal ocupan ~15 % abajo; los botones (me gusta, comentar…) solo la mitad inferior derecha.
   - tiktok: la descripción y la música ocupan más abajo (~25 %); los botones suben desde ~40 % y son más anchos (~18 %).
   - instagram (Reels): ~20 % abajo y botones desde ~45 % (~15 %). */
const PLATAFORMAS = {
  youtube: { arriba: 0.15, abajo: 0.15, derecha: 0.14, derechaDesde: 0.5 },
  tiktok: { arriba: 0.12, abajo: 0.25, derecha: 0.18, derechaDesde: 0.4 },
  instagram: { arriba: 0.14, abajo: 0.20, derecha: 0.15, derechaDesde: 0.45 },
};
function shortProfile(nombre) {
  const k = nombre == null || nombre === '' ? 'youtube' : String(nombre).trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(PLATAFORMAS, k)) throw new Error(`«plataforma» "${nombre}" no existe: usa ${Object.keys(PLATAFORMAS).join(', ')} (por defecto youtube).`);
  const p = PLATAFORMAS[k], ev = n => 2 * Math.round(n / 2);
  return { nombre: k, ...p, fgTop: ev(p.arriba * SH), subBottom: ev((1 - p.abajo) * SH), fgBottom: ev((1 - p.abajo) * SH - 140) };
}
const MAX_SHORT = 180;
const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.mkv', '.avi', '.webm', '.mts', '.m2ts', '.mxf'];
let FF = null;
function findFfmpeg() {
  if (FF) return FF;
  const exe = n => (process.platform === 'win32' ? n + '.exe' : n), dirs = [], env = process.env.BEAGU_FFMPEG;
  if (env) dirs.push(/ffmpeg(\.exe)?$/i.test(env) ? path.dirname(env) : env);
  dirs.push(...String(process.env.PATH || '').split(path.delimiter).filter(Boolean));
  const la = process.env.LOCALAPPDATA;
  if (la) {
    dirs.push(path.join(la, 'Microsoft', 'WinGet', 'Links'));
    const pk = path.join(la, 'Microsoft', 'WinGet', 'Packages');
    try { for (const p of fs.readdirSync(pk).filter(n => /ffmpeg/i.test(n))) for (const v of fs.readdirSync(path.join(pk, p))) dirs.push(path.join(pk, p, v, 'bin')); } catch (e) {}
  }
  dirs.push('C:\\ffmpeg\\bin', path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ffmpeg', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin');
  for (const d of dirs) {
    const ffmpeg = path.join(d, exe('ffmpeg')), ffprobe = path.join(d, exe('ffprobe'));
    try { if (fs.existsSync(ffmpeg) && fs.existsSync(ffprobe) && spawnSync(ffmpeg, ['-version'], { windowsHide: true, timeout: 15000 }).status === 0) return (FF = { ffmpeg, ffprobe }); } catch (e) {}
  }
  throw new Error('No encuentro ffmpeg en este ordenador. Instálalo con «winget install Gyan.FFmpeg» (o indica dónde está con la variable BEAGU_FFMPEG) y reinicia Claude Desktop.');
}
/* lanza un programa y junta su salida (stderr, solo el final) */
function run(exe, args, { cwd, timeout = 900000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd, windowsHide: true });
    const out = [], err = []; let errLen = 0;
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => { err.push(d); errLen += d.length; while (errLen > 4e6 && err.length > 1) errLen -= err.shift().length; });
    const timer = setTimeout(() => { try { p.kill(); } catch (e) {} }, timeout);
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.on('close', code => { clearTimeout(timer); resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString('utf8') }); });
  });
}
const ffFail = (what, r) => new Error(`${what}: ffmpeg ha fallado (código ${r.code}).\n` + r.stderr.trim().split(/\r?\n/).slice(-8).join('\n'));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const even = v => Math.max(2, Math.round(v / 2) * 2);
const s1 = t => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',');
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function videoPath(ruta) {
  const file = path.resolve(String(ruta || '').trim().replace(/^["']|["']$/g, ''));
  if (!ruta) throw new Error('Falta «ruta» (o «video» en el guion): la ruta completa del vídeo, p. ej. C:\\Users\\…\\Vídeos\\final.mp4.');
  let st; try { st = fs.statSync(file); } catch (e) { throw new Error(`No existe el vídeo «${file}».`); }
  if (!st.isFile() || !VIDEO_EXT.includes(path.extname(file).toLowerCase())) throw new Error(`«${file}» no es un vídeo (${VIDEO_EXT.join(', ')}).`);
  return file;
}
async function probeVideo(ruta) {
  const file = videoPath(ruta);
  const r = await run(findFfmpeg().ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 60000 });
  if (r.code !== 0) throw new Error(`ffprobe no puede leer «${file}» como vídeo.\n${r.stderr.trim().slice(-400)}`);
  const j = JSON.parse(r.stdout.toString('utf8')), streams = j.streams || [];
  const v = streams.find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic)), a = streams.find(s => s.codec_type === 'audio');
  if (!v) throw new Error(`«${file}» no tiene imagen de vídeo.`);
  const rate = s => { const [n, d] = String(s || '').split('/').map(Number); return n && d ? n / d : 0; };
  const rot = Math.abs(+((v.side_data_list || []).find(d => d.rotation !== undefined) || {}).rotation || +(v.tags && v.tags.rotate) || 0) % 180 === 90;
  // fps nominal (r_frame_rate) si es razonable; si no (vídeos del móvil con fps variables), la media, ajustada a la más cercana de las normales
  const raw = rate(v.r_frame_rate) > 0 && rate(v.r_frame_rate) <= 61 ? rate(v.r_frame_rate) : rate(v.avg_frame_rate) || 30;
  const STD = [[24000 / 1001, '24000/1001'], [24, '24'], [25, '25'], [30000 / 1001, '30000/1001'], [30, '30'], [50, '50'], [60000 / 1001, '60000/1001'], [60, '60']];
  const near = STD.find(([f]) => Math.abs(f - raw) < 0.08) || (raw > 60 ? STD[7] : [raw, String(Math.round(raw))]);
  const fps = near[0];
  return { file, dur: +j.format.duration || +v.duration || 0, fps, fpsOut: near[1],
    w: rot ? v.height : v.width, h: rot ? v.width : v.height, codec: v.codec_name, pixFmt: v.pix_fmt, hdr: /arib-std-b67|smpte2084/.test(v.color_transfer || ''), audio: a ? { codec: a.codec_name, canales: a.channels } : null };
}
/* tipografía de los subtítulos y los rótulos (libass no lee los .woff2 de la app: va guardada en .ttf) */
function shortFont() {
  const cands = [[path.join(__dirname, '..', 'fuentes', 'Anton-Regular.ttf'), 'Anton']];
  try { cands.push([path.join(appDir(), 'app', 'conector', 'fuentes', 'Anton-Regular.ttf'), 'Anton']); } catch (e) {}
  const win = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
  cands.push([path.join(win, 'impact.ttf'), 'Impact'], [path.join(win, 'arialbd.ttf'), 'Arial'], ['/System/Library/Fonts/Supplemental/Impact.ttf', 'Impact']);
  const f = cands.find(([p]) => { try { return fs.existsSync(p); } catch (e) { return false; } });
  if (!f) throw new Error('No encuentro la tipografía de los subtítulos (conector/fuentes/Anton-Regular.ttf).');
  return { file: f[0], name: f[1] };
}
/* carpeta de trabajo temporal con la tipografía al lado: ffmpeg corre dentro y los filtros usan nombres sin ruta */
function workDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-short-')), font = shortFont();
  fs.copyFileSync(font.file, path.join(dir, 'fuente.ttf'));
  // Fase G: las letras de la marca (Bricolage Grotesque, IBM Plex Mono) al lado, para `ass=…:fontsdir=.`
  const fd = fuentesDir();
  if (fd) for (const f of Object.values(MARCA_FUENTES)) { try { fs.copyFileSync(path.join(fd, f.archivo), path.join(dir, f.archivo)); } catch (e) { /* sin esa: libass usa otra */ } }
  return { dir, font: font.name, done: () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} } };
}
function shortsDir() {
  if (process.env.BEAGU_SHORTS_DIR) return process.env.BEAGU_SHORTS_DIR;
  const home = os.homedir(), c = ['Videos', 'Vídeos', path.join('OneDrive', 'Vídeos'), path.join('OneDrive', 'Videos')].map(d => path.join(home, d));
  return path.join(c.find(d => fs.existsSync(d)) || c[0], 'Shorts');
}

/* ---------- transcripción: .srt / .vtt / .sbv / .txt con el mismo nombre que el vídeo ---------- */
function parseSrt(text) {
  const T = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/, out = [];
  const sec = m => (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3] + +('0.' + m[4]);
  for (const block of String(text).replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n'), i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->').map(s => s.match(T));
    const texto = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (a && b && texto) out.push({ desde: sec(a), hasta: sec(b), texto });
  }
  return out;
}
/* frases de un .json de transcripción (con el tiempo de cada palabra si lo trae) */
const frasesDeJson = list => (Array.isArray(list) ? list : []).filter(x => x && !x.dudoso /* P.2: bucles de Whisper y texto sin voz, fuera */ && Number.isFinite(+x.desde) && Number.isFinite(+x.hasta) && String(x.texto || '').trim())
  .map(x => ({ desde: +x.desde, hasta: +x.hasta, texto: String(x.texto), ...(Array.isArray(x.palabras) && x.palabras.length ? { palabras: x.palabras.map(w => ({ texto: String(w.texto), desde: +w.desde, hasta: +w.hasta })) } : {}) }));
const fmtTramos = list => list.map(([a, b]) => `${s1(a)}–${s1(b)} s`).join(', ');
const SIN_PALABRAS = n => `La transcripción «${n}» no trae el tiempo de cada palabra: los subtítulos palabra a palabra se reparten según la longitud de cada palabra (menos exactos). Hazla con transcribir_medio para tener el segundo de cada palabra.`;
/* La transcripción de un vídeo. Orden: la que se pasa en `ruta` (un .json de transcribir_medio solo vale si es de ESTE archivo: misma ruta, tamaño y fecha);
   si no, la guardada en app\medios\transcripciones\ de ese archivo exacto que cubre `tramos` ([[desde, hasta]], segundos del vídeo; la misma caché que usa la app);
   si no, un .srt/.vtt/.txt con el mismo nombre. Devuelve { file, text, frases, avisos } o null. Lo que no cubre o no trae por palabra, va en `avisos`. */
function findTranscript(file, ruta, tramos = null) {
  const avisos = [], need = Array.isArray(tramos) && tramos.length ? tramos.map(t => (Array.isArray(t) ? [+t[0], +t[1]] : [+t.desde, +t.hasta])).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a) : null;
  let T = null, id = null; try { T = transLib(); id = T.identidad(file); } catch (e) { /* sin las transcripciones guardadas: solo valen los archivos de texto */ }
  const quitaBom = t => t.replace(/^﻿/, '');
  if (ruta) {
    const f = path.resolve(String(ruta));
    let text; try { if (!fs.statSync(f).isFile()) throw new Error('no es un archivo'); text = quitaBom(fs.readFileSync(f, 'utf8')); } catch (e) { throw new Error(`No puedo leer la transcripción «${ruta}».`); }
    if (/\.json$/i.test(f)) { // el .json que deja transcribir_medio (o la app): frases con el tiempo de cada palabra
      let j; try { j = JSON.parse(text); } catch (e) { throw new Error(`No puedo leer la transcripción «${ruta}».`); }
      if (T && id) { // solo vale la de este archivo exacto
        const h = T.cabecera(f); let motivo = '';
        if (h && h.archivo && path.resolve(h.archivo).toLowerCase() !== id.file.toLowerCase()) motivo = `es de «${h.archivo}»`;
        else if (h && h.tam !== undefined && h.mtime !== undefined && (h.tam !== id.tam || h.mtime !== id.mtime)) motivo = 'el vídeo ha cambiado (otro tamaño o fecha) desde que se transcribió';
        else if (h && h.archivo && h.tam === undefined && id.mtime > fs.statSync(f).mtimeMs + 2000) motivo = 'el vídeo se modificó después de transcribirlo';
        else if (!h || !h.archivo) avisos.push(`La transcripción «${path.basename(f)}» no dice de qué vídeo es: no se ha podido comprobar que sea de éste.`);
        if (motivo) throw new Error(`La transcripción «${f}» no vale para este vídeo: ${motivo}. Hazla con transcribir_medio({ "ruta": "${file}" }) (se guarda sola y se usa sola) o quita «transcripcion».`);
        const falta = need && Number.isFinite(+j.desde) && Number.isFinite(+j.duracion) ? T.huecos(need, [[+j.desde, +j.desde + +j.duracion]]) : [];
        if (falta.length) avisos.push(`La transcripción «${path.basename(f)}» no cubre ${fmtTramos(falta)} del vídeo: ahí no hay subtítulos. Transcribe ese trozo con transcribir_medio({ "ruta": "${file}", "desde": …, "hasta": … }) y se usará sola.`);
      }
      if (T) T.anotar(j); // P.2: marca lo dudoso (frasesDeJson lo salta)
      const fr = frasesDeJson(j.frases);
      if (fr.length && !fr.every(x => x.palabras)) avisos.push(SIN_PALABRAS(path.basename(f)));
      return { file: f, text: fr.map(x => x.texto).join('\n'), frases: fr.length ? fr : null, avisos, voz: Array.isArray(j.voz) ? j.voz : null };
    }
    const frases = /\.(srt|vtt|sbv)$/i.test(f) || text.includes('-->') ? parseSubs(text, f) : null;
    if (frases && frases.length) avisos.push(SIN_PALABRAS(path.basename(f)));
    return { file: f, text, frases: frases && frases.length ? frases : null, avisos };
  }
  // la guardada de este archivo exacto (la misma caché que la app), si cubre lo que se pide
  let parcial = null;
  if (T && id) {
    try {
      const lib = whisperLib(), cargadas = T.listar(T.dirDe(path.join(appDir(), 'app')), id, { version: lib.VERSION || 1 }).map(T.cargar).filter(Boolean);
      if (cargadas.length) {
        const falta = need ? T.huecos(need, cargadas.map(e => [e.desde, e.hasta])) : [];
        const solo = need ? T.quienCubre(cargadas, Math.min(...need.map(n => n[0])), Math.max(...need.map(n => n[1]))) : null;
        let fr = null;
        if (solo) fr = frasesDeJson(solo.r.frases); // una sola transcripción lo cubre todo: sus frases tal cual
        else { const w = T.palabrasDe(cargadas); fr = w.length && lib.frasesCortas ? frasesDeJson(lib.frasesCortas(w)) : null; }
        if (fr && fr.length) {
          let oida = null; try { const VOZ = servidorMod('voz.cjs'); oida = VOZ.leer(path.join(appDir(), 'app'), id.file); fr = VOZ.reparaFrases(fr, oida); } catch (e) { /* una app sin voz.cjs */ }
          const r = { ...(oida ? { oida } : {}), file: (solo || cargadas[0]).json, text: fr.map(x => x.texto).join('\n'), frases: fr, avisos: [], guardada: true, voz: solo && Array.isArray(solo.r.voz) ? solo.r.voz : null };
          if (!falta.length) return r;
          parcial = { r: Object.assign(r, { falta }), falta, nombre: path.basename(r.file) + (cargadas.length > 1 ? ' y otras' : '') };
        }
      }
    } catch (e) { /* sin Whisper en la app: se sigue con los archivos de texto */ }
  }
  const base = file.slice(0, -path.extname(file).length);
  for (const f of ['.srt', '.vtt', '.sbv', '.txt'].map(e => base + e)) {
    try {
      if (!fs.statSync(f).isFile()) continue;
      const text = quitaBom(fs.readFileSync(f, 'utf8')), frases = /\.(srt|vtt|sbv)$/i.test(f) || text.includes('-->') ? parseSubs(text, f) : null;
      if (frases && frases.length) avisos.push(SIN_PALABRAS(path.basename(f)));
      if (parcial) avisos.push(`Hay una transcripción guardada con el tiempo de cada palabra, pero solo cubre una parte (falta ${fmtTramos(parcial.falta)}): se usa «${path.basename(f)}». Transcribe lo que falta con transcribir_medio para tener los tiempos exactos.`);
      return { file: f, text, frases: frases && frases.length ? frases : null, avisos };
    } catch (e) { /* sin ese archivo */ }
  }
  if (parcial) { parcial.r.avisos.push(`La transcripción guardada «${parcial.nombre}» no cubre ${fmtTramos(parcial.falta)} del vídeo: ahí no hay subtítulos. Transcribe ese trozo con transcribir_medio({ "ruta": "${file}", "desde": …, "hasta": … }) y se usará sola.`); return parcial.r; }
  return null;
}

/* ---------- paquete de publicación del vídeo largo (O.3, F-12): guardar_publicacion ----------
   Claude redacta capítulos, títulos, descripción, etiquetas y comentario fijado; el conector comprueba las reglas de YouTube y lo deja en un .txt. */
const PUB = { tituloMax: 60, capMin: 3, capSep: 10, hashtagsMax: 3, etiquetasMax: 500, descripcionMax: 5000 };
/** "m:ss", "h:mm:ss" o segundos (número o texto) -> segundos; NaN si no vale */
function parseTiempo(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : NaN;
  const s = String(v ?? '').trim();
  if (/^\d+([.,]\d+)?$/.test(s)) return +s.replace(',', '.');
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d+))?$/.exec(s);
  return m ? (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3] + +('0.' + (m[4] || '0')) : NaN;
}
/** segundos -> "m:ss" (o "h:mm:ss" con horas = true) */
function fmtTiempo(t, horas = false) {
  const n = Math.round(t), h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), s = n % 60;
  return horas ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${Math.floor(n / 60)}:${String(s).padStart(2, '0')}`;
}
const nombreSeguro = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
/** comprueba el paquete con las reglas de YouTube y arma el texto del .txt -> { errs, avisos, texto, resumen } */
function armarPublicacion(args) {
  const errs = [], avisos = [], dur = Number.isFinite(+args.duracion) && +args.duracion > 0 ? +args.duracion : 0;
  // capítulos: empiezan en 0:00, al menos 3, de 10 s como mínimo cada uno
  const caps = [];
  if (!Array.isArray(args.capitulos)) errs.push('Falta «capitulos»: [{ "tiempo":"0:00", "titulo":"Intro" }, …] (al menos 3).');
  else {
    args.capitulos.forEach((c, i) => {
      const t = parseTiempo(c && (c.tiempo ?? c.desde)), titulo = String((c && c.titulo) || '').replace(/\s+/g, ' ').trim();
      if (!Number.isFinite(t)) errs.push(`Capítulo ${i + 1}: «tiempo» no vale (usa "m:ss", "h:mm:ss" o segundos).`);
      else if (!titulo) errs.push(`Capítulo ${i + 1}: falta el «titulo».`);
      else caps.push({ t: Math.round(t), titulo });
    });
    if (caps.length === args.capitulos.length) {
      if (caps.length < PUB.capMin) errs.push(`Hay ${caps.length} capítulos: YouTube pide al menos ${PUB.capMin}.`);
      if (caps.length && caps[0].t !== 0) errs.push(`El primer capítulo tiene que empezar en 0:00 (empieza en ${fmtTiempo(caps[0].t)}).`);
      caps.forEach((c, i) => {
        const sig = caps[i + 1], fin = sig ? sig.t : dur;
        if (sig && sig.t <= c.t) errs.push(`Los capítulos tienen que ir en orden: «${sig.titulo}» (${fmtTiempo(sig.t)}) no va después de «${c.titulo}» (${fmtTiempo(c.t)}).`);
        else if (fin && fin - c.t < PUB.capSep) errs.push(`El capítulo «${c.titulo}» (${fmtTiempo(c.t)}) dura ${Math.max(0, Math.round(fin - c.t))} s: YouTube pide ${PUB.capSep} s como mínimo.`);
      });
      if (!dur) avisos.push('No has pasado «duracion» (segundos del vídeo): no se ha podido comprobar que el último capítulo dure 10 s o más.');
    }
  }
  const horas = caps.some(c => c.t >= 3600) || dur >= 3600;
  // títulos: tres, de 60 caracteres como máximo
  const titulos = Array.isArray(args.titulos) ? args.titulos.map(t => String(t ?? '').replace(/\s+/g, ' ').trim()) : [];
  if (titulos.length !== 3 || titulos.some(t => !t)) errs.push(`Hacen falta 3 títulos (has pasado ${titulos.filter(Boolean).length}): «titulos»: ["…", "…", "…"].`);
  titulos.forEach((t, i) => { if (t.length > PUB.tituloMax) errs.push(`Título ${i + 1}: ${t.length} caracteres (máximo ${PUB.tituloMax}): «${t}».`); });
  // descripción con hasta 3 hashtags (los de «hashtags» se añaden al final si no están ya)
  let desc = String(args.descripcion || '').replace(/\r/g, '').trim();
  if (!desc) errs.push('Falta la «descripcion».');
  const enDesc = (desc.match(/(?:^|\s)#[\p{L}\p{N}_]+/gu) || []).map(h => h.trim());
  const extra = (Array.isArray(args.hashtags) ? args.hashtags : []).map(h => '#' + String(h).replace(/^#+/, '').replace(/\s+/g, '')).filter(h => h.length > 1);
  const hashtags = [];
  for (const h of [...enDesc, ...extra]) if (!hashtags.some(x => x.toLowerCase() === h.toLowerCase())) hashtags.push(h);
  if (hashtags.length > PUB.hashtagsMax) errs.push(`Hay ${hashtags.length} hashtags (${hashtags.join(' ')}): YouTube admite ${PUB.hashtagsMax}; con más ignora todos.`);
  if (desc && caps.length && !/^\s*(?:\d+:)?\d{1,2}:\d{2}\s/m.test(desc)) desc += '\n\nCapítulos:\n' + caps.map(c => `${fmtTiempo(c.t, horas)} ${c.titulo}`).join('\n'), avisos.push('La descripción no traía los capítulos: se han añadido al final.');
  const faltan = extra.filter(h => !enDesc.some(x => x.toLowerCase() === h.toLowerCase()));
  if (desc && faltan.length && hashtags.length <= PUB.hashtagsMax) desc += '\n\n' + faltan.join(' ');
  if (desc.length > PUB.descripcionMax) errs.push(`La descripción tiene ${desc.length} caracteres (máximo ${PUB.descripcionMax}).`);
  // etiquetas: 500 caracteres en total (con comas, y comillas en las de varias palabras)
  const etiquetas = [];
  for (const e of Array.isArray(args.etiquetas) ? args.etiquetas : []) { const t = String(e ?? '').replace(/^#+/, '').replace(/\s+/g, ' ').trim(); if (t && !etiquetas.some(x => x.toLowerCase() === t.toLowerCase())) etiquetas.push(t); }
  const largoEt = etiquetas.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + Math.max(0, etiquetas.length - 1);
  if (largoEt > PUB.etiquetasMax) errs.push(`Las etiquetas suman ${largoEt} caracteres (máximo ${PUB.etiquetasMax}): quita algunas.`);
  if (!etiquetas.length) avisos.push('Sin etiquetas.');
  const comentario = String(args.comentario_fijado || '').replace(/\r/g, '').trim();
  if (!comentario) avisos.push('Sin comentario fijado.');
  if (comentario.length > 10000) errs.push('El comentario fijado supera los 10 000 caracteres.');
  const texto = [
    `PAQUETE DE PUBLICACIÓN${args.nombre ? ' · ' + nombreSeguro(args.nombre) : ''}`, '',
    '== TÍTULOS (elige uno; máximo 60 caracteres) ==', ...titulos.map((t, i) => `${i + 1}. ${t}  (${t.length})`), '',
    '== DESCRIPCIÓN ==', desc, '',
    `== ETIQUETAS (${largoEt}/${PUB.etiquetasMax}) ==`, etiquetas.join(', '), '',
    '== COMENTARIO FIJADO ==', comentario, '',
  ].join('\n');
  return { errs, avisos, texto, resumen: `${caps.length} capítulos (${caps.length ? fmtTiempo(caps[0].t, horas) + ' a ' + fmtTiempo(caps[caps.length - 1].t, horas) : '—'}), ${titulos.length} títulos, ${hashtags.length} hashtags, ${etiquetas.length} etiquetas (${largoEt}/${PUB.etiquetasMax})` };
}
/** dónde se escribe: la carpeta pedida o la del vídeo */
function carpetaDe(args) {
  if (args.carpeta) return path.resolve(String(args.carpeta).trim().replace(/^["']|["']$/g, ''));
  if (args.ruta) return path.dirname(path.resolve(String(args.ruta).trim().replace(/^["']|["']$/g, '')));
  throw new Error('Falta «ruta» (el vídeo: el archivo se deja a su lado) o «carpeta» (dónde guardarlo).');
}
const nombreBase = args => nombreSeguro(args.nombre) || (args.ruta ? nombreSeguro(path.basename(String(args.ruta).trim().replace(/^["']|["']$/g, ''), path.extname(String(args.ruta)))) : '') || 'video';
function guardarPublicacion(args) {
  const dc = args.carpeta ? { dir: null, nota: '' } : destinoCanal(args, 'publicacion', { silencio: !!args.ruta }), dir = dc.dir || carpetaDe(args), p = armarPublicacion({ ...args, nombre: args.nombre || (args.ruta ? path.basename(String(args.ruta)) : '') });
  if (dc.nota) p.avisos.push(dc.nota);
  if (p.errs.length) throw new Error('El paquete de publicación tiene errores (no se ha guardado nada):\n- ' + p.errs.join('\n- '));
  fs.mkdirSync(dir, { recursive: true });
  const file = dc.dir ? canalLib().libre(dir, canalLib().nombreArchivo({ fecha: dc.video ? dc.video.mes : undefined, tema: dc.video ? canalLib().temaDe(dc.video) : nombreBase(args), tipo: 'publicacion' }), 'txt').file : path.join(dir, `${nombreBase(args)}_publicacion.txt`);
  fs.writeFileSync(file, p.texto, 'utf8');
  return withWarnings(`Guardado: ${file}\n${p.resumen}. {{autor}} lo abre y copia cada parte a YouTube Studio (el título que prefiera, la descripción con los capítulos, las etiquetas y el comentario para fijar).`, p.avisos);
}

/* ---------- subtítulos .srt para YouTube y sus traducciones (O.3, F-13): guardar_srt ---------- */
const SRT = { linea: 42, lineas: 2, min: 1, max: 7 };
/** reparte un texto en líneas de 42 caracteres como mucho (2 líneas, lo más parejas posible); null si no cabe */
function envolverLineas(texto) {
  const t = String(texto).replace(/\s+/g, ' ').trim();
  if (t.length <= SRT.linea) return [t];
  const ws = t.split(' ');
  let mejor = null;
  for (let i = 1; i < ws.length; i++) {
    const a = ws.slice(0, i).join(' '), b = ws.slice(i).join(' ');
    if (a.length <= SRT.linea && b.length <= SRT.linea) { const d = Math.abs(a.length - b.length); if (!mejor || d < mejor.d) mejor = { d, l: [a, b] }; }
  }
  return mejor && mejor.l;
}
/** parte una frase en subtítulos que caben (≤ 2 líneas de 42 y ≤ 7 s), cortando mejor tras la puntuación; con `palabras` usa su tiempo, si no lo reparte por el largo */
function trocearSub(texto, desde, hasta, palabras) {
  const t = String(texto).replace(/\s+/g, ' ').trim();
  if (!t) return [];
  if (envolverLineas(t) && hasta - desde <= SRT.max) return [{ desde, hasta, texto: t }];
  let ws;
  if (Array.isArray(palabras) && palabras.length) ws = palabras.map(w => ({ t: String(w.texto), d: +w.desde, h: +w.hasta }));
  else { const p = t.split(' '), total = p.reduce((n, w) => n + w.length + 1, 0); let at = desde; ws = p.map(w => { const d = (hasta - desde) * (w.length + 1) / total, o = { t: w, d: at, h: at + d }; at += d; return o; }); }
  const out = [], largo = (i, j) => ws.slice(i, j).map(w => w.t).join(' ');
  for (let i = 0; i < ws.length;) {
    let j = i + 1;
    while (j < ws.length && ws[j].h - ws[i].d <= SRT.max && envolverLineas(largo(i, j + 1))) j++;
    if (j < ws.length) { // no es el último trozo: mejor cortar tras un punto (o, si no, tras una coma) que ya llene la mitad
      const corte = re => { for (let q = j; q > i + 1; q--) if (re.test(ws[q - 1].t) && largo(i, q).length >= 34) return q; return 0; };
      j = corte(/[.?!…]["”»)]*$/) || corte(/[,;:]["”»)]*$/) || j;
    }
    out.push({ desde: ws[i].d, hasta: ws[j - 1].h, texto: largo(i, j) });
    i = j;
  }
  return out;
}
/** los subtítulos de una transcripción (frases con o sin palabras), con las reglas de YouTube -> { cues: [{ desde, hasta, texto }], avisos } */
function generarCues(frases) {
  const avisos = [], cues = [];
  for (const f of frases) cues.push(...trocearSub(f.texto, f.desde, f.hasta, f.palabras));
  cues.sort((a, b) => a.desde - b.desde);
  for (let i = 0; i < cues.length - 1; i++) if (cues[i].hasta > cues[i + 1].desde) cues[i].hasta = Math.max(cues[i].desde, cues[i + 1].desde); // sin solaparse
  for (let i = 0; i < cues.length; i++) { // de 1 s como mínimo: se alarga hasta el siguiente o se une a él
    const c = cues[i], sig = cues[i + 1];
    if (c.hasta - c.desde >= SRT.min - 1e-9) continue;
    c.hasta = sig ? Math.min(c.desde + SRT.min, sig.desde) : c.desde + SRT.min;
    if (c.hasta - c.desde < SRT.min - 1e-9 && sig) {
      const junto = c.texto + ' ' + sig.texto;
      if (envolverLineas(junto) && sig.hasta - c.desde <= SRT.max) { sig.desde = c.desde; sig.texto = junto; cues.splice(i, 1); i--; continue; }
    }
    if (c.hasta - c.desde < SRT.min - 1e-9) avisos.push(`El subtítulo «${c.texto}» (${mmss(c.desde)}) dura ${s1(c.hasta - c.desde)} s: menos del mínimo de 1 s.`);
  }
  for (const c of cues) { c.desde = r3(c.desde); c.hasta = r3(c.hasta); }
  return { cues, avisos };
}
/** comprueba subtítulos ya hechos con las reglas de YouTube -> lista de incumplimientos */
function reglasSrt(cues) {
  const out = [];
  cues.forEach((c, i) => {
    const l = envolverLineas(c.texto), d = c.hasta - c.desde;
    if (!l) out.push(`Subtítulo ${i + 1} (${mmss(c.desde)}): no cabe en ${SRT.lineas} líneas de ${SRT.linea} caracteres.`);
    if (d < SRT.min - 1e-6) out.push(`Subtítulo ${i + 1} (${mmss(c.desde)}): dura ${s1(d)} s (mínimo ${SRT.min} s).`);
    if (d > SRT.max + 1e-6) out.push(`Subtítulo ${i + 1} (${mmss(c.desde)}): dura ${s1(d)} s (máximo ${SRT.max} s).`);
  });
  return out;
}
const tiempoSrt = t => { const n = Math.max(0, Math.round(t * 1000)); return `${String(Math.floor(n / 3600000)).padStart(2, '0')}:${String(Math.floor(n % 3600000 / 60000)).padStart(2, '0')}:${String(Math.floor(n % 60000 / 1000)).padStart(2, '0')},${String(n % 1000).padStart(3, '0')}`; };
const textoSrt = cues => cues.map((c, i) => `${i + 1}\n${tiempoSrt(c.desde)} --> ${tiempoSrt(c.hasta)}\n${(envolverLineas(c.texto) || [c.texto]).join('\n')}\n`).join('\n');
/** las traducciones (textos en orden, o { n, texto }) sobre los subtítulos de origen, conservando sus tiempos; una que no cabe en 2 líneas se reparte en dos subtítulos dentro del mismo tiempo */
function aplicarTraducciones(cues, trads) {
  const errs = [], avisos = [], por = new Map();
  if (!Array.isArray(trads)) errs.push('«traducciones» tiene que ser una lista.');
  else if (trads.every(t => typeof t === 'string')) {
    if (trads.length !== cues.length) errs.push(`Hay ${cues.length} subtítulos y has pasado ${trads.length} traducciones: tiene que haber una por subtítulo, en orden (o usa [{ "n":3, "texto":"…" }]).`);
    else trads.forEach((t, i) => por.set(i, t));
  } else for (const t of trads) {
    const n = t && Number.isInteger(+t.n) ? +t.n : 0;
    if (n < 1 || n > cues.length) errs.push(`Traducción con «n» fuera de rango (hay ${cues.length} subtítulos): ${JSON.stringify(t).slice(0, 60)}.`);
    else por.set(n - 1, String(t.texto ?? ''));
  }
  if (errs.length) return { errs, avisos, cues: [] };
  const out = [];
  cues.forEach((c, i) => {
    if (!por.has(i)) { avisos.push(`Sin traducción para el subtítulo ${i + 1} (${mmss(c.desde)}): se omite.`); return; }
    const t = String(por.get(i)).replace(/\s+/g, ' ').trim();
    if (!t) { avisos.push(`Traducción vacía en el subtítulo ${i + 1} (${mmss(c.desde)}): se omite.`); return; }
    out.push(...trocearSub(t, c.desde, c.hasta, null).map(x => ({ ...x, desde: r3(x.desde), hasta: r3(x.hasta) })));
  });
  return { errs, avisos, cues: out };
}
function guardarSrt(args) {
  if (!args.ruta) throw new Error('Falta «ruta»: el vídeo cuya transcripción se exporta (el .srt se deja a su lado, o en «carpeta»).');
  const file = path.resolve(String(args.ruta).trim().replace(/^["']|["']$/g, '')), idioma = String(args.idioma || 'es').trim();
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,4})?$/.test(idioma)) throw new Error('«idioma» tiene que ser un código como es, en, ro o pt-BR.');
  const tx = findTranscript(file, args.transcripcion);
  if (!tx || !tx.frases) throw new Error(`No hay una transcripción con tiempos de «${path.basename(file)}»: hazla con transcribir_medio({ "ruta": "${file}" }) (se guarda sola y se usa sola) o pasa «transcripcion».`);
  const desde = Math.max(0, +args.desde || 0), hasta = Math.max(0, +args.hasta || 0);
  if (hasta && hasta <= desde) throw new Error('«hasta» tiene que ser mayor que «desde».');
  const frases = tx.frases.filter(f => !(desde || hasta) || (f.hasta > desde && f.desde < (hasta || Infinity)));
  if (!frases.length) throw new Error('No hay frases en ese tramo de la transcripción.');
  const g = generarCues(frases), avisos = [...(tx.avisos || []).filter(a => !a.includes('no trae el tiempo de cada palabra')), ...g.avisos];
  let finales = g.cues;
  if (args.traducciones !== undefined) {
    if (!args.idioma || idioma === 'es') throw new Error('Con «traducciones» pasa también «idioma»: el código de la lengua a la que traduces (en, ro, pt…).');
    const t = aplicarTraducciones(g.cues, args.traducciones);
    if (t.errs.length) throw new Error('Las traducciones tienen errores (no se ha guardado nada):\n- ' + t.errs.join('\n- '));
    finales = t.cues; avisos.push(...t.avisos);
  }
  const malos = reglasSrt(finales); if (malos.length) avisos.push(...malos.slice(0, 8), ...(malos.length > 8 ? [`… y ${malos.length - 8} incumplimientos más.`] : []));
  const dc = args.carpeta ? { dir: null, nota: '' } : destinoCanal(args, 'srt', { silencio: true }), dir = dc.dir || carpetaDe(args); fs.mkdirSync(dir, { recursive: true });
  if (dc.nota) avisos.push(dc.nota);
  const salida = dc.dir ? canalLib().libre(dir, canalLib().nombreArchivo({ fecha: dc.video ? dc.video.mes : undefined, tema: dc.video ? canalLib().temaDe(dc.video) : nombreBase(args), tipo: 'subtitulos', detalle: idioma }), 'srt').file : path.join(dir, `${nombreBase(args)}.${idioma}.srt`);
  fs.writeFileSync(salida, textoSrt(finales), 'utf8');
  const lista = args.traducciones === undefined && g.cues.length <= 150
    ? '\n\nSubtítulos en orden (para traducirlos: guardar_srt con los mismos «ruta»' + (desde || hasta ? ', «desde» y «hasta»' : '') + ', «idioma»:"en" y «traducciones»: un texto por número):\n' + g.cues.map((c, i) => `${i + 1} [${mmss(c.desde)}] ${c.texto}`).join('\n')
    : args.traducciones === undefined ? `\n\nSon ${g.cues.length} subtítulos: para traducirlos pide un tramo con «desde» y «hasta» (unos 10 min cada vez) y verás sus textos numerados.` : '';
  return withWarnings(`Guardado: ${salida}\n${finales.length} subtítulos (${idioma}${args.traducciones === undefined ? ', texto original' : ', traducción con los tiempos del original'}), con las reglas de YouTube: ${SRT.linea} caracteres por línea, ${SRT.lineas} líneas como máximo, de ${SRT.min} a ${SRT.max} s.${lista}`, avisos);
}

/* ---------- buscar en todas las transcripciones (O.8, F-15) ---------- */
/** .sbv de YouTube: «0:00:01.000,0:00:03.500» y el texto debajo */
function parseSbv(text) {
  const T = /^\s*(\d+):(\d{2}):(\d{2})[.,](\d{1,3})\s*,\s*(\d+):(\d{2}):(\d{2})[.,](\d{1,3})\s*$/, out = [];
  for (const block of String(text).replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter(l => l.trim() !== ''), m = lines.length ? T.exec(lines[0]) : null;
    if (!m) continue;
    const texto = lines.slice(1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (texto) out.push({ desde: +m[1] * 3600 + +m[2] * 60 + +m[3] + +('0.' + m[4]), hasta: +m[5] * 3600 + +m[6] * 60 + +m[7] + +('0.' + m[8]), texto });
  }
  return out;
}
/** frases de un archivo de subtítulos según su tipo: .srt/.vtt (-->), .sbv, o el que parezca por dentro */
const parseSubs = (text, f) => (/\.sbv$/i.test(f) || (!text.includes('-->') && /^\s*\d+:\d{2}:\d{2}[.,]\d{1,3}\s*,\s*\d+:\d{2}:\d{2}/m.test(text)) ? parseSbv(text) : parseSrt(text));
const sinTildes = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const EXT_TRANS = ['.json', '.srt', '.vtt', '.sbv', '.txt'];
/** carpetas donde buscar: medios/transcripciones de la app y las de BEAGU_TRANSCRIPCIONES_DIR (varias separadas por «;») */
function carpetasTranscripciones() {
  const out = [];
  try { out.push(transLib().dirDe(path.join(appDir(), 'app'))); } catch (e) { /* sin app: solo las configuradas */ }
  for (const d of String(process.env.BEAGU_TRANSCRIPCIONES_DIR || '').split(/[;\n]/).map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean)) out.push(path.resolve(d));
  return [...new Set(out)];
}
function archivosDe(dir, prof = 3) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; }
  const out = [];
  for (const e of ents) {
    const f = path.join(dir, e.name);
    if (e.isDirectory() && prof > 0) out.push(...archivosDe(f, prof - 1));
    else if (e.isFile() && EXT_TRANS.includes(path.extname(e.name).toLowerCase())) out.push(f);
  }
  return out;
}
function buscarEnTranscripciones(args) {
  const q = sinTildes(String(args.texto || '').replace(/\s+/g, ' ').trim());
  if (!q) throw new Error('Falta «texto»: lo que buscar (una palabra o una frase), p. ej. "rodilla".');
  const max = Math.min(100, Math.max(1, Math.floor(+args.max) || 30)), dirs = carpetasTranscripciones();
  if (!dirs.length) throw new Error('No hay carpetas de transcripciones: la app no está en este ordenador y no se ha definido BEAGU_TRANSCRIPCIONES_DIR.');
  const prio = f => EXT_TRANS.indexOf(path.extname(f).toLowerCase()), grupos = new Map();
  for (const d of dirs) for (const f of archivosDe(d)) { const k = path.join(path.dirname(f), path.basename(f, path.extname(f))).toLowerCase(), g = grupos.get(k); if (!g || prio(f) < prio(g)) grupos.set(k, f); } // de .json y .srt con el mismo nombre, solo el .json
  const hallazgos = [], vistos = new Set(); let leidas = 0;
  for (const f of grupos.values()) {
    let text; try { if (fs.statSync(f).size > 30e6) continue; text = fs.readFileSync(f, 'utf8').replace(/^﻿/, ''); } catch (e) { continue; }
    const ext = path.extname(f).toLowerCase(); let frases = null, video = f, sinTiempo = false;
    if (ext === '.json') { let j; try { j = JSON.parse(text); } catch (e) { continue; } frases = frasesDeJson(j && j.frases); if (j && j.archivo) video = String(j.archivo); }
    else if (ext === '.txt') { frases = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map((texto, i) => ({ desde: i, hasta: i, texto })); sinTiempo = true; if (text.includes('-->')) { const p = parseSrt(text); if (p.length) { frases = p; sinTiempo = false; } } }
    else frases = parseSubs(text, f);
    if (!frases || !frases.length) continue;
    leidas++;
    const nombre = path.basename(video, path.extname(video));
    frases.forEach((fr, i) => {
      if (!sinTildes(fr.texto).includes(q)) return;
      const clave = sinTildes(nombre) + '|' + (sinTiempo ? 'l' + i : Math.round(fr.desde)); if (vistos.has(clave)) return; vistos.add(clave); // la misma frase en dos transcripciones (tramos que se pisan, .srt y .json)
      const cut = s => (s.length > 110 ? s.slice(0, 107) + '…' : s);
      // la frase larga (un cue de .sbv o una línea de .txt) se recorta alrededor de lo buscado, no por el principio: así se ve la palabra
      const centrar = s => { const k = sinTildes(s).indexOf(q); if (s.length <= 110 || k < 0 || k + q.length <= 107) return cut(s); const a = Math.max(0, Math.min(k - 40, s.length - 107)); return '…' + s.slice(a, a + 107).trimStart() + (a + 107 < s.length ? '…' : ''); };
      hallazgos.push({ video, fuente: f, t: fr.desde, sinTiempo, linea: i + 1, texto: centrar(fr.texto), antes: i ? cut(frases[i - 1].texto) : '', despues: i < frases.length - 1 ? cut(frases[i + 1].texto) : '' });
    });
  }
  if (!hallazgos.length) return `Sin resultados para «${args.texto}» en ${leidas} transcripciones (${dirs.join('; ')}).`;
  hallazgos.sort((a, b) => a.video.localeCompare(b.video) || a.t - b.t);
  const videos = new Set(hallazgos.map(h => h.video)), mostrar = hallazgos.slice(0, max), lineas = [];
  lineas.push(`«${args.texto}»: ${hallazgos.length} coincidencia${hallazgos.length === 1 ? '' : 's'} en ${videos.size} vídeo${videos.size === 1 ? '' : 's'} (${leidas} transcripciones leídas).${hallazgos.length > max ? ` Se muestran las ${max} primeras: pasa «max» o una búsqueda más concreta.` : ''}`);
  let ultimo = null;
  for (const h of mostrar) {
    if (h.video !== ultimo) { lineas.push('', `${path.basename(h.video)}  (${h.video})`); ultimo = h.video; }
    lineas.push(`  ${h.sinTiempo ? `línea ${h.linea}` : `${mmss(h.t)} (${s1(h.t)} s)`} · ${[h.antes, `⟦${h.texto}⟧`, h.despues].filter(Boolean).join(' ')}`);
  }
  return lineas.join('\n');
}

/* ---------- hoja de fotogramas: varios instantes en una imagen, con el segundo en la esquina ---------- */
/* frames: [{ file, t, label, graph?(entrada, salida) }] → JPEG en base64 */
async function frameSheet(work, frames, { w, h, cols, jpg = false }) {
  const args = ['-hide_banner', '-v', 'error', '-y'], g = [];
  frames.forEach(f => (jpg ? args.push('-i', f.file) : args.push('-ss', Math.max(0, f.t).toFixed(3), '-t', '3', '-i', f.file)));
  let extra = frames.length; // Fase H: un fotograma puede traer una segunda entrada (file2, t2): la grabación de pantalla de un short dividido
  frames.forEach(f => { if (f.file2) { args.push('-ss', Math.max(0, f.t2).toFixed(3), '-t', '3', '-i', f.file2); f.idx2 = extra++; } });
  frames.forEach((f, i) => {
    g.push(`[${i}:v]trim=end_frame=1,setpts=PTS-STARTPTS[t${i}]`);
    if (f.file2) g.push(`[${f.idx2}:v]trim=end_frame=1,setpts=PTS-STARTPTS[u${i}]`);
    g.push(f.graph ? f.graph(`t${i}`, `g${i}`, i, `u${i}`) : `[t${i}]null[g${i}]`);
    g.push(`[g${i}]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:-1:-1:color=black,setsar=1,format=yuv420p,` +
      `drawtext=fontfile=fuente.ttf:text='${f.label}':x=8:y=h-th-8:fontsize=${Math.round(Math.min(w, h) / 9)}:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=6[f${i}]`);
  });
  g.push(`${frames.map((f, i) => `[f${i}]`).join('')}concat=n=${frames.length}:v=1:a=0,tile=${cols}x${Math.ceil(frames.length / cols)}:padding=6:margin=6:color=0x12232B${jpg ? ',scale=out_range=pc,format=yuvj420p' : ''}[out]`); // de fotos JPG sale con el rango a medias y el codificador lo rechaza
  fs.writeFileSync(path.join(work.dir, 'hoja.txt'), g.join(';\n'), 'utf8');
  const r = await run(findFfmpeg().ffmpeg, [...args, '-/filter_complex', 'hoja.txt', '-map', '[out]', '-frames:v', '1', '-q:v', '3', 'hoja.jpg'], { cwd: work.dir, timeout: 300000 });
  if (r.code !== 0) throw ffFail('Hoja de fotogramas', r);
  return fs.readFileSync(path.join(work.dir, 'hoja.jpg')).toString('base64');
}
const sheetLayout = n => (n === 1 ? { cols: 1, w: 1280, h: 720 } : n <= 4 ? { cols: 2, w: 800, h: 450 } : n <= 9 ? { cols: 3, w: 512, h: 288 } : n <= 20 ? { cols: 4, w: 384, h: 216 } : { cols: 5, w: 320, h: 180 });
const zonesFilter = p => `drawbox=x=0:y=0:w=iw:h=ih*${p.arriba}:color=red@0.2:t=fill,drawbox=x=0:y=ih*${+(1 - p.abajo).toFixed(4)}:w=iw:h=ih*${p.abajo}:color=red@0.2:t=fill,` +
  `drawbox=x=iw*${+(1 - p.derecha).toFixed(4)}:y=ih*${p.derechaDesde}:w=iw*${p.derecha}:h=ih*${+(1 - p.abajo - p.derechaDesde).toFixed(4)}:color=red@0.2:t=fill`;

/* cambios de plano de un tramo (segundos del vídeo) */
async function sceneCuts(file, desde, len) {
  const r = await run(findFfmpeg().ffmpeg, ['-hide_banner', '-nostats', '-ss', desde.toFixed(3), '-t', len.toFixed(3), '-i', file, '-an', '-sn', '-vf', "scale=320:-2,select='gt(scene,0.15)',showinfo", '-f', 'null', '-'], { timeout: 600000 });
  if (r.code !== 0) throw ffFail('Cambios de plano', r);
  const cuts = [];
  for (const m of r.stderr.matchAll(/Parsed_showinfo[^\n]*?pts_time:\s*([\d.]+)/g)) { const t = desde + +m[1]; if (!cuts.length || t - cuts[cuts.length - 1] > 0.4) cuts.push(t); }
  return cuts;
}

/* F-2: x, y, zoom y ancho recomendados y estado del sujeto en cada plano (ok, cara_cortada_en_origen, sin_sujeto, sujeto_se_mueve) */
async function sujetoPorPlano(vid, shots, args) {
  if (args.sujeto === false) return [];
  const a = shots[0][0], b = shots[shots.length - 1][1];
  if (b - a > 300) return ['Sujeto por plano: se omite en tramos de más de 5 minutos (analiza un tramo más corto).'];
  if (!detectorSujeto()) return ['Sujeto por plano: ' + AVISO_SIN_DETECTOR];
  let muestras;
  try { muestras = await detectarSujeto(vid, a, b); } catch (e) { return [`Sujeto por plano: no se ha podido detectar (${String(e.message).split('\n')[0]}).`]; }
  const out = ['Sujeto por plano (detectado a 3 fotogramas por segundo; x e y = centro de la cara o de la persona, en fracciones del plano; "zoom" y "ancho" = lo recomendado para el recorte vertical; ancho = fracción del ancho del plano que enseña el short):'];
  shots.forEach(([c, d], k) => {
    const r = resumirSujeto(muestras, c, d, vid), id = `Plano ${k + 1} (${s1(c)}–${s1(d)} s)`;
    if (r.estado === 'sin_sujeto') out.push(`- ${id}: sin_sujeto (detectado en ${Math.round(r.cobertura * 100)} % de los fotogramas). Ni cara ni persona: sirve de paisaje o detalle.`);
    else {
      const datos = `x ${r.x} · y ${r.y} · zoom ${r.zoom} · ancho ${r.ancho} · ${r.tipo}`;
      const corte = r.cortes.length ? ` · la cara ya está cortada en el vídeo original (${r.cortes.map(z => `${fmtSeg(z.desde)}–${fmtSeg(z.hasta)} s, borde ${z.bordes.map(q => BORDE_TXT[q]).join(' y ')}`).join('; ')}): ningún recorte lo arregla; usa "entero" con fondo borroso, acorta o descarta ese trozo` : '';
      out.push(`- ${id}: ${r.estado} · ${datos}${corte}${r.seMueve ? ` · se desplaza ${r.recorrido} del ancho del plano: usa "seguir": true` : ''}`);
    }
  });
  return out;
}

async function analyzeVideo(args) {
  const vid = await probeVideo(args.ruta);
  const hasRange = args.desde != null || args.hasta != null;
  const desde = clamp(+args.desde || 0, 0, vid.dur), hasta = clamp(args.hasta != null ? +args.hasta : vid.dur, desde, vid.dur), len = hasta - desde;
  if (hasRange && len < 0.2) throw new Error('El tramo es demasiado corto: «hasta» tiene que ser mayor que «desde».');
  const tr = findTranscript(vid.file, args.transcripcion, [[desde, hasRange ? hasta : vid.dur]]);
  const lines = [`Vídeo: ${vid.file}`, `Duración ${mmss(vid.dur)} (${s1(vid.dur)} s) · ${vid.w}×${vid.h} · ${Math.round(vid.fps * 100) / 100} fps · ${vid.codec} · ${vid.audio ? `sonido ${vid.audio.codec}, ${vid.audio.canales} canales` : 'SIN sonido'}`];
  let tiempos, cuts = null;
  const work = workDir();
  try {
    if (Array.isArray(args.tiempos) && args.tiempos.length) {
      tiempos = args.tiempos.slice(0, 12).map(Number).filter(Number.isFinite).map(t => clamp(t, 0, Math.max(0, vid.dur - 0.05)));
      lines.push('Fotogramas pedidos, con una cuadrícula al 10 % para medir zonas ([x, y, w, h] en fracciones del plano).');
    } else if (hasRange || vid.dur <= 300) {
      cuts = await sceneCuts(vid.file, desde, len);
      const edges = [desde, ...cuts, hasta], shots = edges.slice(0, -1).map((a, i) => [a, edges[i + 1]]).filter(([a, b]) => b - a > 0.05);
      lines.push(`${hasRange ? `Tramo ${s1(desde)}–${s1(hasta)} s` : 'Vídeo entero'}: ${shots.length} plano${shots.length === 1 ? '' : 's'}.`);
      lines.push('Planos (segundos del vídeo): ' + shots.map(([a, b]) => `${s1(a)}–${s1(b)}`).join(' · '));
      lines.push(...await sujetoPorPlano(vid, shots, args));
      // un fotograma en medio de cada plano y, si sobra sitio, más repartidos por el tramo
      tiempos = shots.map(([a, b]) => (a + b) / 2);
      const step = Math.max(2, len / 16);
      for (let t = desde + step / 2; t < hasta && tiempos.length < 24; t += step) if (tiempos.every(x => Math.abs(x - t) > step / 2)) tiempos.push(t);
      tiempos = tiempos.sort((a, b) => a - b).slice(0, 30);
    } else {
      const step = Math.max(15, vid.dur / 40);
      tiempos = []; for (let t = step / 2; t < vid.dur; t += step) tiempos.push(t);
      lines.push(`Vista general: un fotograma cada ${Math.round(step)} s. Para ver los planos y sus cambios, analiza un tramo con «desde» y «hasta».`);
    }
    const grid = Array.isArray(args.tiempos) && args.tiempos.length;
    const lay = sheetLayout(tiempos.length);
    const image = await frameSheet(work, tiempos.map(t => ({ file: vid.file, t, label: `${s1(t)} s`, graph: grid ? (i, o) => `[${i}]drawgrid=w=iw/10:h=ih/10:t=2:c=white@0.45[${o}]` : null })), lay);
    lines.push(`Hoja de fotogramas: ${tiempos.length}, con el segundo del vídeo en la esquina.`);
    if (tr) {
      const fr = tr.frases ? tr.frases.filter(f => !hasRange || (f.hasta > desde - 2 && f.desde < hasta + 2)) : null;
      const body = fr ? fr.map(f => `[${s1(f.desde)}–${s1(f.hasta)}] ${f.texto}`).join('\n') : tr.text.trim();
      lines.push(`\nTranscripción (${path.basename(tr.file)}${fr ? `, ${fr.length} frases, segundos del vídeo` : ', sin tiempos'}):\n${body.length > 60000 ? body.slice(0, 60000) + '\n… (cortada: analiza un tramo para ver el resto)' : body}`);
      if (tr.frases) lines.push('\nSi el guion no lleva «subtitulos», montar_short usa esta transcripción.');
      for (const a of tr.avisos) lines.push('\nAviso: ' + a);
      if (fr) { const bp = bloquePrivacidad(fr), bd = bloqueDatos(fr, vid.file, args.gpx, args.huso); if (bp) lines.push('\n' + bp); if (bd) lines.push('\n' + bd); }
    } else lines.push('\nNo hay transcripción de este vídeo: ni una guardada (transcribir_medio la hace con Whisper y la guarda; después se usa sola) ni un .srt, .vtt, .sbv o .txt con el mismo nombre. También puedes pasar una con «transcripcion».');
    return { content: [{ type: 'image', data: image, mimeType: 'image/jpeg' }, { type: 'text', text: lines.join('\n') }] };
  } finally { work.done(); }
}


/* ---------- el sujeto de cada plano (fase O.7: posición medida, aviso de cara cortada y seguimiento) ----------
   Detector: OpenCV en Python (conector/server/sujeto.py, sin GPU y sin internet): YuNet para caras (233 KB, el modelo va en herramientas/deteccion/;
   vale con casco, gorra o gafas) y, donde no hay cara, el detector de personas HOG que trae OpenCV (cuerpo entero; no ve a quien va de espaldas
   y cortado por el encuadre). ffmpeg saca los fotogramas a 3 por segundo y 640 px de ancho; OpenCV devuelve las cajas SIN recortar al borde.
   Todo lo demás es lógica pura y se prueba sin vídeos (resumirSujeto, rutaDeSujeto, exprRuta, tramosCortados). */
const SUJ = { fps: 3, ancho: 640, borde: 0.012, minCobertura: 0.3, movimiento: 0.1, zonaMuerta: 0.03, zonaMuertaY: 0.05, vMax: 0.3, suavidad: 0.4, simplificar: 0.004, maxTramo: 900, caraEnCrop: 0.3 };
const r4 = v => Math.round(v * 10000) / 10000;
/* fracción del ancho del plano que cubre el recorte vertical con zoom 1 */
const anchoCrop = vid => Math.min(1, (SW / SH) * vid.h / vid.w);
/* la caja que manda en un fotograma: la cara más grande y segura; si no hay caras, la persona más grande */
function cajaDeSujeto(cajas) {
  const lista = Array.isArray(cajas) ? cajas.filter(c => c && [c.x, c.y, c.w, c.h].every(Number.isFinite)) : [];
  const caras = lista.filter(c => c.k === 'cara'), pool = caras.length ? caras : lista.filter(c => c.k === 'persona');
  return pool.length ? pool.reduce((a, b) => (b.w * b.h * (b.p || 1) > a.w * a.h * (a.p || 1) ? b : a)) : null;
}
/* los bordes del fotograma original que toca (o rebasa) la caja; en una persona el borde de abajo no cuenta (los pies siempre llegan) */
function bordesTocados(c, m = SUJ.borde) {
  const b = [];
  if (c.x < m) b.push('izquierdo');
  if (c.x + c.w > 1 - m) b.push('derecho');
  if (c.y < m) b.push('superior');
  if (c.k === 'cara' && c.y + c.h > 1 - m) b.push('inferior');
  return b;
}
/* el punto del sujeto (fracciones del plano): el centro de la cara o, en una persona, la cabeza */
const puntoSujeto = c => [clamp(c.x + c.w / 2, 0, 1), clamp(c.k === 'cara' ? c.y + c.h / 2 : c.y + c.h * 0.18, 0, 1)];
const percentilSuj = (v, p) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))] : 0; };
/* muestras [{ t, c }] (t en segundos del vídeo, c la caja del sujeto o null) a partir de las cajas de cada fotograma */
const muestrasDeCajas = (frames, desde, fps = SUJ.fps) => (frames || []).map((cajas, i) => ({ t: desde + i / fps, c: cajaDeSujeto(cajas) }));
/* lo medido en [desde, hasta): estado, x, y, zoom y ancho recomendados, y los trozos con el sujeto cortado en el original */
function resumirSujeto(muestras, desde, hasta, vid, fps = SUJ.fps) {
  let ms = (muestras || []).filter(m => m.t >= desde - 1e-6 && m.t < hasta - 1e-6);
  if (!ms.length && muestras && muestras.length) { const mid = (desde + hasta) / 2, m = muestras.reduce((a, b) => (Math.abs(b.t - mid) < Math.abs(a.t - mid) ? b : a)); if (Math.abs(m.t - mid) <= 1 / fps + 1e-6) ms = [m]; }
  const con = ms.filter(m => m.c), cobertura = ms.length ? con.length / ms.length : 0, cw0 = anchoCrop(vid);
  const out = { desde: r3(desde), hasta: r3(hasta), muestras: ms.length, cobertura: r3(cobertura), cortes: [], estado: 'sin_sujeto' };
  if (!ms.length || cobertura < SUJ.minCobertura) return out;
  const pts = con.map(m => puntoSujeto(m.c)), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  out.tipo = con.filter(m => m.c.k === 'cara').length >= con.length / 2 ? 'cara' : 'persona';
  out.x = r3(percentilSuj(xs, 0.5)); out.y = r3(percentilSuj(ys, 0.5));
  const caras = con.filter(m => m.c.k === 'cara').map(m => m.c.w);
  const zoom = caras.length ? clamp(Math.round(SUJ.caraEnCrop * cw0 / Math.max(0.01, percentilSuj(caras, 0.5)) * 20) / 20, 1, 1.6) : 1;
  out.zoom = zoom; out.ancho = r3(cw0 / zoom);
  // rachas seguidas de muestras con la caja tocando (o rebasando) el borde del original → { desde, hasta, bordes } en segundos del vídeo.
  // Cuenta una racha de al menos 0,6 s (o la del tramo entero si es más corto): un solo fotograma que roza el borde no es una cara cortada
  const rachas = []; let racha = null;
  const cerrar = () => { if (racha) rachas.push({ desde: r3(Math.max(desde, racha.a)), hasta: r3(Math.min(hasta, racha.b)), bordes: [...racha.bordes] }); racha = null; };
  for (const m of ms) {
    const b = m.c ? bordesTocados(m.c) : [];
    if (b.length) { if (!racha) racha = { a: m.t, b: m.t, bordes: new Set() }; racha.b = m.t + 1 / fps; b.forEach(x => racha.bordes.add(x)); }
    else if (racha && !m.c) racha.b = m.t + 1 / fps; // sin detección entre dos tocadas: la cara se ha ido por el borde y la racha sigue
    else cerrar();
  }
  cerrar();
  const minRacha = Math.min(0.6, ms.length / fps) - 1e-6;
  out.cortes = rachas.filter(c => c.hasta - c.desde >= minRacha);
  const recorrido = percentilSuj(xs, 0.9) - percentilSuj(xs, 0.1);
  out.recorrido = r3(recorrido); out.seMueve = cw0 < 1 && recorrido > SUJ.movimiento;
  out.estado = out.cortes.length ? 'cara_cortada_en_origen' : out.seMueve ? 'sujeto_se_mueve' : 'ok';
  return out;
}
const interpolar = (pts, t) => {
  if (!pts.length) return 0;
  if (t <= pts[0][0]) return pts[0][1];
  if (t >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  let i = 1; while (pts[i][0] < t) i++;
  const [t0, v0] = pts[i - 1], [t1, v1] = pts[i];
  return t1 > t0 ? v0 + (v1 - v0) * (t - t0) / (t1 - t0) : v1;
};
/* seguimiento con zona muerta: la cámara no se mueve mientras el sujeto esté a menos de `zm` de ella; fuera, va hacia él con una fracción del error
   y con velocidad máxima (vMax por segundo): sin temblor ni tirones */
function seguirConZonaMuerta(vals, paso, zm) {
  const out = []; let c = vals[0];
  for (let i = 0; i < vals.length; i++) {
    const e = vals[i] - c;
    if (i > 0 && Math.abs(e) > zm) c += Math.sign(e) * Math.min((Math.abs(e) - zm) * SUJ.suavidad * 2, SUJ.vMax * paso);
    out.push(c);
  }
  return out;
}
/* quita los puntos que una recta entre sus vecinos reproduce con un error menor que eps (Ramer–Douglas–Peucker sobre x e y) */
function simplificarRuta(pts, eps) {
  if (pts.length <= 2) return pts;
  const keep = new Set([0, pts.length - 1]);
  (function rec(a, b) {
    let mx = 0, im = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.max(...[1, 2].map(k => Math.abs(pts[i][k] - (pts[a][k] + (pts[b][k] - pts[a][k]) * (pts[i][0] - pts[a][0]) / ((pts[b][0] - pts[a][0]) || 1)))));
      if (d > mx) { mx = d; im = i; }
    }
    if (mx > eps && im > 0) { keep.add(im); rec(a, im); rec(im, b); }
  })(0, pts.length - 1);
  return pts.filter((_, i) => keep.has(i));
}
/* la trayectoria [[t, x, y]] (t en segundos desde el principio del tramo; x e y = centro del recorte en fracciones del plano) para seguir al sujeto en [desde, hasta]; null si no hay detecciones */
function rutaDeSujeto(muestras, desde, hasta, fps = SUJ.fps) {
  const len = hasta - desde; if (!(len > 0)) return null;
  const con = (muestras || []).filter(m => m.c && m.t >= desde - 1 / fps && m.t <= hasta + 1 / fps).map(m => ({ t: m.t - desde, p: puntoSujeto(m.c) }));
  if (!con.length) return null;
  // mediana de 3 para quitar una detección suelta (un falso positivo de un solo fotograma)
  const med = k => con.map((m, i) => [con[Math.max(0, i - 1)], m, con[Math.min(con.length - 1, i + 1)]].map(q => q.p[k]).sort((a, b) => a - b)[1]);
  const mx = med(0), my = med(1), px = con.map((m, i) => [m.t, mx[i]]), py = con.map((m, i) => [m.t, my[i]]);
  const n = Math.max(2, Math.ceil(len * fps) + 1), paso = len / (n - 1), tt = Array.from({ length: n }, (_, i) => i * paso);
  const cx = seguirConZonaMuerta(tt.map(t => interpolar(px, t)), paso, SUJ.zonaMuerta), cy = seguirConZonaMuerta(tt.map(t => interpolar(py, t)), paso, SUJ.zonaMuertaY);
  return simplificarRuta(tt.map((t, i) => [r3(t), r4(cx[i]), r4(cy[i])]), SUJ.simplificar);
}
/* x, y del recorte en el instante t (segundos desde el principio del tramo) según la ruta */
const posicionEn = (ruta, t) => ({ x: interpolar(ruta.map(p => [p[0], p[1]]), t), y: interpolar(ruta.map(p => [p[0], p[2]]), t) });
/* expresión de ffmpeg (en `t`) de la función lineal a trozos que pasa por los puntos [[t, v]] */
function exprRuta(pts) {
  const p = pts.filter((q, i) => !i || q[0] > pts[i - 1][0]);
  if (p.length < 2 || p.every(q => q[1] === p[0][1])) return String(p[0][1]);
  let e = String(p[p.length - 1][1]);
  for (let i = p.length - 2; i >= 0; i--) {
    const [t0, v0] = p[i], [t1, v1] = p[i + 1];
    e = `if(lt(t,${t1}),${v1 === v0 ? v0 : `${v0}+(${v1 - v0})*(t-${t0})/${r3(t1 - t0)}`},${e})`;
  }
  return e;
}
const fmtSeg = n => s1(n).replace('.', ',');
const BORDE_TXT = { izquierdo: 'izquierdo', derecho: 'derecho', superior: 'de arriba', inferior: 'de abajo' };
/* los trozos con el sujeto ya cortado en el original: [{ i, desde, hasta, bordes }] (segundos del vídeo; los contiguos se juntan) */
function tramosCortados(tramos) {
  const out = [];
  for (const tr of tramos || []) {
    if (!tr.sujeto || tr.sujeto.estado !== 'cara_cortada_en_origen') continue;
    for (const c of tr.sujeto.cortes.length ? tr.sujeto.cortes : [{ desde: tr.desde, hasta: tr.hasta, bordes: [] }]) {
      const last = out[out.length - 1];
      if (last && c.desde - last.hasta < 0.2 && c.desde >= last.desde) { last.hasta = Math.max(last.hasta, c.hasta); c.bordes.forEach(b => { if (!last.bordes.includes(b)) last.bordes.push(b); }); }
      else out.push({ i: tr.i, desde: c.desde, hasta: c.hasta, bordes: [...c.bordes] });
    }
  }
  return out;
}
/* lo medido, para añadir a la respuesta de montar_short, ver_short y crear_short_proyecto ('' si no hay nada que decir) */
function textoSujeto(G) {
  const L = [], cort = tramosCortados(G.tramos);
  if (cort.length) {
    L.push('CARA CORTADA EN EL ORIGEN: aquí la cara ya está cortada (o fuera de cuadro) en el vídeo original y ningún reencuadre lo arregla; no se ha inventado nada:');
    for (const c of cort) L.push(`- ${fmtSeg(c.desde)}–${fmtSeg(c.hasta)} s (tramos[${c.i}]): ${c.bordes.length ? `la caja del sujeto toca el borde ${c.bordes.map(b => BORDE_TXT[b]).join(' y ')}` : 'el sujeto toca el borde'}.`);
    L.push('Alternativas: encuadre "entero" (el plano completo sobre el fondo desenfocado, como fondoBorroso), acortar el tramo para dejar ese trozo fuera, o descartarlo. Decide con la hoja de fotogramas.');
  }
  const mueve = (G.tramos || []).filter(t => t.sujeto && t.sujeto.seMueve && !t.ruta);
  if (mueve.length) L.push(`El sujeto se mueve más de un tercio del recorte en: ${mueve.map(t => `tramos[${t.i}] ${fmtSeg(t.desde)}–${fmtSeg(t.hasta)} s`).join(' · ')}. Con "seguir": true el recorte lo acompaña; o trocea el tramo con una «x» por plano.`);
  const sin = (G.tramos || []).filter(t => t.seguir && t.sujeto && t.sujeto.estado === 'sin_sujeto');
  if (sin.length) L.push(`«seguir» sin sujeto detectado (se usan x e y fijos): ${sin.map(t => `tramos[${t.i}] ${fmtSeg(t.desde)}–${fmtSeg(t.hasta)} s`).join(' · ')}.`);
  const sig = (G.tramos || []).filter(t => t.ruta).length;
  if (sig) L.push(`Seguimiento del sujeto activo en ${sig} tramo${sig === 1 ? '' : 's'} (trayectoria suavizada, con zona muerta).`);
  return L.length ? '\n' + L.join('\n') : '';
}

/* ---- el detector (Python + OpenCV) ---- */
let PYTHON;
function findPython() {
  if (PYTHON !== undefined) return PYTHON;
  const cand = [];
  if (process.env.BEAGU_PYTHON) cand.push([process.env.BEAGU_PYTHON, []]);
  cand.push(['python', []], ['py', ['-3.12']], ['py', ['-3']]);
  for (const [exe, pre] of cand) {
    try { const r = require('child_process').spawnSync(exe, [...pre, '-c', 'import cv2; cv2.FaceDetectorYN'], { windowsHide: true, timeout: 30000 }); if (r.status === 0) return (PYTHON = { exe, pre }); } catch (e) { /* siguiente */ }
  }
  return (PYTHON = null);
}
function findModeloSujeto() {
  const dirs = [];
  if (process.env.BEAGU_YUNET) dirs.push(process.env.BEAGU_YUNET);
  try { dirs.push(path.join(appDir(), 'app', 'herramientas', 'deteccion')); } catch (e) { /* sin app */ }
  dirs.push(path.join(__dirname, '..', '..', 'herramientas', 'deteccion'));
  for (const d of dirs) {
    try { if (/\.onnx$/i.test(d) && fs.statSync(d).isFile()) return d; const f = fs.readdirSync(d).find(n => /yunet.*\.onnx$/i.test(n)); if (f) return path.join(d, f); } catch (e) { /* no existe */ }
  }
  return null;
}
const AVISO_SIN_DETECTOR = 'No hay detector del sujeto: hace falta Python con opencv-python-headless (python -m pip install opencv-python-headless==4.10.0.84) y el modelo face_detection_yunet_2023mar.onnx en app\\herramientas\\deteccion\\ (instalar-deteccion.ps1 lo descarga una vez).';
/* disponible → { py, modelo, script }; si no, null. Con OpenCV 5 (sin HOG) vale igual, solo con caras: el 22/12/2026 otro programa lo actualizó y el detector entero se quedó apagado */
function detectorSujeto() {
  if (process.env.BEAGU_SIN_SUJETO) return null;
  const py = findPython(), modelo = findModeloSujeto(), script = path.join(__dirname, 'sujeto.py');
  return py && modelo && fs.existsSync(script) ? { py, modelo, script } : null;
}
const CACHE_SUJETO = new Map();
/* detecta el sujeto en [desde, hasta] del vídeo → [{ t, c }] (3 por segundo). Lanza si algo falla */
async function detectarSujeto(vid, desde, hasta) {
  const det = detectorSujeto(); if (!det) throw new Error(AVISO_SIN_DETECTOR);
  const st = fs.statSync(vid.file), key = [vid.file, st.size, Math.round(st.mtimeMs), r3(desde), r3(hasta)].join('|');
  if (CACHE_SUJETO.has(key)) return CACHE_SUJETO.get(key);
  const work = workDir();
  try {
    fs.mkdirSync(path.join(work.dir, 'fr'));
    const r = await run(findFfmpeg().ffmpeg, ['-hide_banner', '-nostats', '-y', '-ss', desde.toFixed(3), '-t', (hasta - desde).toFixed(3), '-i', vid.file, '-an', '-sn', '-vf', `fps=${SUJ.fps},scale=${SUJ.ancho}:-2`, '-q:v', '3', path.join(work.dir, 'fr', 'f_%05d.jpg')], { timeout: 900000 });
    if (r.code !== 0) throw ffFail('Sacar fotogramas para detectar al sujeto', r);
    const p = await run(det.py.exe, [...det.py.pre, det.script, path.join(work.dir, 'fr'), det.modelo], { timeout: 600000 });
    if (p.code !== 0) throw new Error('El detector del sujeto ha fallado: ' + p.stderr.trim().split('\n').pop());
    const muestras = muestrasDeCajas(JSON.parse(p.stdout.toString('utf8')).frames, desde);
    CACHE_SUJETO.set(key, muestras); if (CACHE_SUJETO.size > 40) CACHE_SUJETO.delete(CACHE_SUJETO.keys().next().value);
    return muestras;
  } finally { work.done(); }
}
/* ANTES de partir por silencios: detecta el sujeto en cada tramo de recorte o partido (tr.muestras). Si no se puede, avisa solo cuando se pidió «seguir» */
async function detectarEnTramos(tramos, vid, g, avisos) {
  const pide = tramos.filter(t => ['recorte', 'partido'].includes(t.modo));
  if (!pide.length || g.sujeto === false) return;
  if (!detectorSujeto()) { if (pide.some(t => t.seguir)) avisos.push(AVISO_SIN_DETECTOR + ' Sin él, «seguir» usa los x e y fijos.'); return; }
  if (pide.reduce((s, t) => s + t.len, 0) > SUJ.maxTramo) { avisos.push(`El guion pide detectar al sujeto en más de ${SUJ.maxTramo} s de vídeo: se omite (ni avisos de cara cortada ni «seguir»). Usa menos tramos.`); return; }
  for (const t of pide) {
    try { t.muestras = await detectarSujeto(vid, t.desde, t.hasta); } catch (e) { avisos.push(`tramos[${t.i}]: no se ha podido detectar al sujeto (${String(e.message).split('\n')[0]}).`); }
  }
}
/* DESPUÉS de partir por silencios: lo medido (tr.sujeto) y, con «seguir», la trayectoria (tr.ruta) de cada tramo */
function aplicarSujeto(tramos, vid) {
  for (const t of tramos) {
    if (!t.muestras) continue;
    t.sujeto = resumirSujeto(t.muestras, t.desde, t.hasta, vid);
    if (t.seguir && ['recorte', 'partido'].includes(t.modo) && t.sujeto.estado !== 'sin_sujeto') t.ruta = rutaDeSujeto(t.muestras, t.desde, t.hasta);
  }
}
/* ---------- guion del short ---------- */
const MODES = ['recorte', 'partido', 'apilado', 'zona', 'entero'];
/* [x, y, w, h] en fracciones del plano (o en píxeles si algún valor pasa de 1) */
function parseZona(z, vid) {
  if (!Array.isArray(z) || z.length !== 4 || !z.every(v => Number.isFinite(+v))) return null;
  z = z.map(Number); if (z.some(v => v > 1)) z = [z[0] / vid.w, z[1] / vid.h, z[2] / vid.w, z[3] / vid.h];
  const [zx, zy] = [clamp(z[0], 0, 0.98), clamp(z[1], 0, 0.98)];
  return [zx, zy, clamp(z[2], 0.02, 1 - zx), clamp(z[3], 0.02, 1 - zy)];
}
/* ---------- quitar silencios y respiros (opción «silencios» del guion de los shorts) ----------
   Cada tramo se parte en subtramos que saltan las pausas (jump cuts). Las pausas salen, por este orden, de las palabras de la transcripción guardada,
   de sus rangos de voz y, de respaldo, de silencedetect de ffmpeg. La lógica de troceo es pura (cortarPausas, pausasDePalabras, pausasDeVoz, trocearTramo). */
const SIL_DEF = { minimo: 0.35, margen: 0.08, ruido: -35 }, ZOOM_DINAMICO = 1.12, MAX_SUBTRAMOS = 150;
/* true / { minimo, margen, ruido } → opciones; false/null → null (sin quitar silencios) */
function parseSilencios(v) {
  if (v === undefined || v === null || v === false) return null;
  if (typeof v === 'string' && /^(no|false|0)$/i.test(v)) return null;
  const o = v && typeof v === 'object' ? v : {}, num = (x, d, a, b) => (x !== null && x !== undefined && x !== '' && Number.isFinite(+x) ? clamp(+x, a, b) : d);
  return { minimo: num(o.minimo, SIL_DEF.minimo, 0.1, 5), margen: num(o.margen, SIL_DEF.margen, 0, 0.5), ruido: num(o.ruido, SIL_DEF.ruido, -70, -10) };
}
/* los huecos [a, b] entre rangos ordenados (con el hueco inicial y el final) */
function huecos(rangos, desde, hasta) {
  const out = []; let t = desde;
  for (const [a, b] of rangos) { if (a > t) out.push([t, a]); t = Math.max(t, b); }
  if (hasta > t) out.push([t, hasta]);
  return out;
}
/* huecos entre palabras dentro de [desde, hasta] (las palabras se asignan por su punto medio); null si no hay ninguna */
function pausasDePalabras(frases, desde, hasta) {
  const ws = [];
  for (const f of frases || []) for (const p of f.palabras || []) { const m = (p.desde + p.hasta) / 2; if (m >= desde && m < hasta) ws.push([Math.max(p.desde, desde), Math.min(p.hasta, hasta)]); }
  if (!ws.length) return null;
  ws.sort((a, b) => a[0] - b[0]);
  return huecos(ws, desde, hasta);
}
/* lo que no es voz dentro de [desde, hasta] a partir de los rangos de voz [[a, b]]; null si ninguno toca el tramo */
function pausasDeVoz(voz, desde, hasta) {
  const vs = (Array.isArray(voz) ? voz : []).map(r => (Array.isArray(r) ? [+r[0], +r[1]] : [+(r && r.desde), +(r && r.hasta)])).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a && b > desde && a < hasta)
    .map(([a, b]) => [Math.max(a, desde), Math.min(b, hasta)]).sort((a, b) => a[0] - b[0]);
  return vs.length ? huecos(vs, desde, hasta) : null;
}
/* los trozos [a, b] de [desde, hasta] que quedan al saltar las pausas de al menos `minimo` s (dejando `margen` s de pausa a cada lado) */
function cortarPausas(desde, hasta, pausas, { minimo, margen, cola = margen }) { // cola: lo que se deja después de la voz, si se pide más que antes
  const cortes = (pausas || []).filter(([a, b]) => b - a >= minimo - 1e-9 && b - a - cola - margen >= 0.04).map(([a, b]) => [a + cola, b - margen]).sort((x, y) => x[0] - y[0]);
  const out = []; let t = desde;
  for (const [a, b] of cortes) { if (a - t >= 0.1) out.push([t, a]); t = Math.max(t, b); }
  if (hasta - t >= 0.1) out.push([t, hasta]);
  return out.length ? out : [[desde, hasta]];
}
/* un tramo del guion → subtramos con los mismos ajustes. `ritmo` { n, dinamico }: con «dinamico» los saltos alternan zoom ×1 y ×1,12 (n lleva la cuenta de todo el short) */
function trocearTramo(tr, trozos, ritmo = null) {
  return trozos.map(([a, b]) => {
    const t = { ...tr, desde: a, hasta: b, len: b - a };
    if (a !== trozos[0][0]) delete t.trans; // la transición es de la entrada del tramo, no de cada trozo
    if (ritmo && ritmo.dinamico) { if (ritmo.n % 2 === 1) t.zoom = clamp(tr.zoom * ZOOM_DINAMICO, 1, 4); ritmo.n++; }
    return t;
  });
}
/* silencedetect de ffmpeg sobre el trozo del tramo: pausas [a, b] en segundos del vídeo */
async function pausasFfmpeg(vid, desde, hasta, { minimo, ruido }) {
  const FFM = findFfmpeg(), r = await run(FFM.ffmpeg, ['-hide_banner', '-nostats', '-ss', desde.toFixed(3), '-t', (hasta - desde).toFixed(3), '-i', vid.file, '-vn', '-map', '0:a:0', '-af', `silencedetect=noise=${ruido}dB:d=${minimo}`, '-f', 'null', '-'], { timeout: 300000 });
  if (r.code !== 0) throw ffFail('Detectar silencios', r);
  const out = []; let ini = null;
  for (const m of r.stderr.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const v = desde + Math.max(0, +m[2]);
    if (m[1] === 'start') ini = v; else if (ini !== null) { out.push([ini, Math.min(v, hasta)]); ini = null; }
  }
  if (ini !== null && hasta > ini) out.push([ini, hasta]);
  return out;
}
const solapa = (rangos, a, b) => (rangos || []).some(([x, y]) => y > a && x < b);
/* parte los tramos del guion que piden «silencios». tx: la transcripción ({ frases, voz, falta }) o null. Devuelve los tramos nuevos, con i y off recalculados */
async function quitarSilencios(tramos, vid0, txs, ritmo, avisos) {
  const out = [], estado = { n: 0, dinamico: ritmo === 'dinamico' };
  for (const tr of tramos) {
    if (!tr.sil) { out.push(tr); continue; }
    const vid = tr.vid || vid0, tx = txs instanceof Map ? txs.get(vid.file) || null : txs; // F-8: cada tramo, con la transcripción de su vídeo
    const w = `tramos[${tr.i}]`, cubre = !(tx && solapa(tx.falta, tr.desde, tr.hasta));
    let pausas = null, fuente = '', sil = tr.sil;
    if (tx && cubre && tx.oida) { // los bordes que caen con la voz sonando van al silencio de al lado, y tras la voz se deja sitio para la última sílaba
      const VOZ = servidorMod('voz.cjs'), e = VOZ.empieza(tr.desde, tx.oida), f = VOZ.acaba(tr.hasta, tx.oida), suena = t => tx.oida.some(([a, b]) => t > a + 0.02 && t < b - 0.02);
      if (suena(tr.desde) && e.limpio) tr.desde = Math.min(tr.desde, e.t); if (suena(tr.hasta) && f.limpio) tr.hasta = Math.min(vid.dur || Infinity, Math.max(tr.hasta, f.t)); tr.len = tr.hasta - tr.desde; sil = { ...sil, cola: Math.max(sil.margen, VOZ.MARGENES.cola) };
    }
    if (tx && cubre && tx.frases) { pausas = pausasDePalabras(tx.frases, tr.desde, tr.hasta); fuente = 'las palabras de la transcripción'; }
    if (!pausas && tx && cubre && tx.voz) { pausas = pausasDeVoz(tx.voz, tr.desde, tr.hasta); fuente = 'los rangos de voz'; }
    if (!pausas) {
      if (!vid.audio) { avisos.push(`${w}: el vídeo no tiene sonido: no se pueden quitar silencios.`); out.push(tr); continue; }
      try { pausas = await pausasFfmpeg(vid, tr.desde, tr.hasta, tr.sil); fuente = 'silencedetect de ffmpeg'; } catch (e) { avisos.push(`${w}: no se han podido detectar los silencios (${String(e.message).split('\n')[0]}).`); out.push(tr); continue; }
    }
    const trozos = cortarPausas(tr.desde, tr.hasta, pausas, sil), quitado = tr.len - trozos.reduce((s, [a, b]) => s + b - a, 0);
    avisos.push(`${w}: ${quitado < 0.01 ? 'sin pausas que quitar' : `${trozos.length} trozo${trozos.length === 1 ? '' : 's'}, ${s1(quitado)} s de pausas quitados`} (con ${fuente}).`);
    out.push(...trocearTramo(tr, trozos, estado));
  }
  if (out.length > MAX_SUBTRAMOS) throw new Error(`Quitar los silencios deja ${out.length} trozos: el máximo son ${MAX_SUBTRAMOS}. Sube «minimo» (p. ej. 0,6) o usa menos tramos.`);
  let off = 0; out.forEach((t, k) => { t.i = k; t.off = off; off += t.len; });
  return out;
}

async function loadGuion(args) {
  let g = args.guion !== undefined ? args.guion : args;
  if (typeof g === 'string') { try { g = JSON.parse(g); } catch (e) { throw new Error('«guion» no es un JSON válido.'); } }
  if (!g || typeof g !== 'object') throw new Error('Falta «guion».');
  // Fase H: «marca» del guion. "burbujas": el kit de TikTok (Nunito, morado noche, cian; zonas seguras de 400 px abajo y 130 px a la derecha); sin ella, Mi canal
  let kitId = KIT_CO;
  if (g.marca != null && g.marca !== false && g.marca !== '') { kitId = idKitMarca(g.marca); if (!kitId) throw new Error(`«marca» "${g.marca}" no existe: usa ${KITS_MARCA.map(k => `"${k}"`).join(' o ')} (por defecto, ${KIT_CO}).`); }
  const esIA = kitId === KIT_IA, avisos = [];
  const prof = shortProfile(g.plataforma != null && g.plataforma !== '' ? g.plataforma : esIA ? 'tiktok' : undefined); // el kit de la IA es de TikTok
  // Fase G: «estilo» del guion. "marca" (por defecto): Bricolage Grotesque, cian y sombra suave; "clasico": Anton amarillo y rojo de antes. Con «marca» de la IA no se usa
  const esMarca = esIA || !/^cl[aá]sico$/i.test(String(g.estilo));
  const avisoEstilo = esIA ? (g.estilo != null ? '«estilo» no se usa con la marca "burbujas": se ignora.' : null) : g.estilo != null && esMarca && !/^marca$/i.test(String(g.estilo)) ? `«estilo» "${g.estilo}" no existe: usa "marca" (por defecto) o "clasico". Se usa la marca.` : null;
  // Fase H: «formato»: "dividida" = cámara arriba y grabación de pantalla del móvil abajo (los tramos se cortan sobre el tiempo de la cámara)
  const formato = g.formato == null || g.formato === '' || /^(normal|vertical)$/i.test(String(g.formato)) ? null : /^dividida$/i.test(String(g.formato)) ? 'dividida' : undefined;
  if (formato === undefined) throw new Error(`«formato» "${g.formato}" no existe: usa "dividida" (cámara arriba y pantalla del móvil abajo) o quítalo.`);
  const dividida = formato === 'dividida';
  if (dividida) {
    if (!g.camara || !g.pantalla) throw new Error('El formato "dividida" necesita «camara» (ruta del vídeo de la cámara) y «pantalla» (ruta de la grabación de pantalla del móvil).');
    if (g.video && path.resolve(String(g.video)) !== path.resolve(String(g.camara))) avisos.push('«video» se ignora con el formato "dividida": los tramos se cortan sobre «camara».');
    g = { ...g, video: g.camara };
  }
  // F-8: cada tramo puede traer su «video» (si no, el del guion); el principal es «video» o, sin él, el del primer tramo
  const sondas = new Map(), sonda = async ruta => { const k = videoPath(ruta).toLowerCase(); if (!sondas.has(k)) sondas.set(k, await probeVideo(ruta)); return sondas.get(k); };
  const vid = await sonda(g.video || (Array.isArray(g.tramos) && g.tramos[0] && g.tramos[0].video) || g.video), errs = [];
  if (!Array.isArray(g.tramos) || !g.tramos.length) throw new Error('«tramos» tiene que ser una lista con al menos un tramo { desde, hasta, encuadre }.');
  if (g.tramos.length > 60) throw new Error('Máximo 60 tramos.');
  let pantalla = null, desfase = 0, sincro = null;
  if (dividida) {
    pantalla = await sonda(g.pantalla);
    if (g.desfase != null && g.desfase !== '' && !Number.isFinite(+g.desfase)) throw new Error('«desfase» tiene que ser un número de segundos (el tiempo de la pantalla menos el de la cámara en el mismo instante).');
    if (g.desfase != null && g.desfase !== '') desfase = +g.desfase;
    else {
      sincro = await sincronizarPorSonido(vid.file, pantalla.file, vid.fps);
      if (!sincro.ok) throw new Error(`No he podido sincronizar la cámara y la pantalla por el sonido: ${sincro.motivo} Pasa «desfase» a mano en el guion (segundos que hay que sumar al tiempo de la cámara para llegar al mismo instante en la grabación de pantalla; p. ej. si la palmada suena en el segundo 2,4 de la cámara y en el 1,1 de la pantalla, "desfase": -1.3).`);
      desfase = sincro.desfase;
      avisos.push(`Cámara y pantalla sincronizadas por el sonido: desfase ${String(desfase).replace('.', ',')} s (parecido ${Math.round(sincro.r * 100)} %). Si no cuadra, pasa «desfase» en el guion.`);
    }
  }
  const vts = [];
  for (const [i, t] of g.tramos.entries()) { try { vts.push(!dividida && t && t.video ? await sonda(t.video) : vid); } catch (e) { throw new Error(`tramos[${i}]: ${e.message}`); } }
  let off = 0;
  let tramos = g.tramos.map((t, i) => {
    const w = `tramos[${i}]`, vid = vts[i]; // el vídeo de ESTE tramo
    if (!t || typeof t !== 'object') { errs.push(`${w}: tiene que ser un objeto.`); return null; }
    const desde = +t.desde, hasta = Math.min(+t.hasta, vid.dur);
    if (!Number.isFinite(desde) || !Number.isFinite(hasta) || desde < 0 || hasta - desde < 0.1) { errs.push(`${w}: «desde» y «hasta» tienen que ser segundos del vídeo (0–${s1(vid.dur)}) con hasta > desde.`); return null; }
    if (+t.hasta > vid.dur + 0.1) avisos.push(`${w}: «hasta» pasa del final del vídeo (${s1(vid.dur)} s): se corta ahí.`);
    if (dividida) { // el tiempo de la grabación de pantalla es el de la cámara + «desfase»: el tramo tiene que caber en las dos
      if (desde + desfase < -0.05 || hasta + desfase > pantalla.dur + 0.05) { errs.push(`${w}: ${s1(desde)}–${s1(hasta)} s de la cámara caen en ${s1(desde + desfase)}–${s1(hasta + desfase)} s de la grabación de pantalla, que dura ${s1(pantalla.dur)} s (desfase ${String(desfase).replace('.', ',')} s): usa un tramo que esté en las dos o cambia «desfase».`); return null; }
      if (t.encuadre != null && t.encuadre !== 'recorte' && t.encuadre !== 'dividida') avisos.push(`${w}: con el formato "dividida" no hay «encuadre» (la cámara llena la parte de arriba y la pantalla va entera abajo): se ignora; «x», «y» y «zoom» mueven el recorte de la cámara.`);
    }
    const modo = dividida ? 'dividida' : t.encuadre || 'recorte';
    if (!dividida && !MODES.includes(modo)) { errs.push(`${w}: «encuadre» tiene que ser ${MODES.join(', ')}.`); return null; }
    const out = { i, gi: i, vid, desde, hasta, len: hasta - desde, off, prof, modo, x: clamp(t.x != null ? +t.x : 0.5, 0, 1), y: clamp(t.y != null ? +t.y : 0.5, 0, 1), zoom: clamp(+t.zoom || 1, 1, 4), sil: parseSilencios(t.silencios !== undefined ? t.silencios : g.silencios), seguir: (t.seguir !== undefined ? t.seguir : g.seguir) === true };
    if (out.seguir && !['recorte', 'partido'].includes(modo)) { avisos.push(`${w}: «seguir» solo vale con el encuadre recorte o partido: se ignora.`); out.seguir = false; }
    if (modo === 'zona' || modo === 'partido') {
      out.zona = parseZona(t.zona, vid);
      if (!out.zona) { errs.push(`${w}: «zona» tiene que ser [x, y, w, h] (fracciones 0–1 del plano, desde arriba a la izquierda).`); return null; }
    }
    if (t.transicion != null && t.transicion !== 'corte') { // cómo entra este tramo (solo en crear_short_proyecto: la pinta la app)
      out.trans = transDe(t.transicion); if (!out.trans) { errs.push(`${w}: «transicion» tiene que ser ${TRANS_TIPOS.join(', ')} (o { "tipo", "dur" }).`); return null; }
    }
    // tapar: rectángulos del plano (un rótulo que se ha rehecho) que se borran rellenándolos con lo de alrededor
    if (t.tapar != null) {
      const list = Array.isArray(t.tapar) && Array.isArray(t.tapar[0]) ? t.tapar : [t.tapar];
      out.tapar = list.map(z => parseZona(z, vid));
      if (out.tapar.some(z => !z)) { errs.push(`${w}: «tapar» tiene que ser [x, y, w, h] o una lista de ellos (fracciones 0–1 del plano).`); return null; }
    }
    off += out.len;
    return out;
  }).filter(Boolean);
  if (errs.length) throw new Error('El guion tiene errores:\n- ' + errs.join('\n- '));
  if (g.ritmo !== undefined && !['dinamico', 'normal'].includes(g.ritmo)) avisos.push('«ritmo» tiene que ser "dinamico" o "normal": se ignora.');
  // silencios: la transcripción guardada (palabras y rangos de voz) dice dónde están las pausas; sin ella, ffmpeg
  const vids0 = [...new Set(tramos.map(t => t.vid))], deVid = (ts, v) => ts.filter(t => t.vid === v); // F-8: lo que depende del vídeo se hace vídeo a vídeo
  for (const v of vids0) await detectarEnTramos(deVid(tramos, v), v, g, avisos); // el sujeto de cada plano (cara cortada en el original, «seguir»)
  tramos = await quitarTomas(tramos, vid, g, avisos); off = tramos.reduce((s, t) => s + t.len, 0); // P.3: "tomas":"limpias" (vídeo a vídeo)
  const vids = [...new Set(tramos.map(t => t.vid))];
  const txs = new Map(); // transcripción de cada vídeo (para quitar silencios y para los subtítulos)
  if (tramos.some(t => t.sil)) {
    try { await servidorMod('voz.cjs').asegurar(path.join(appDir(), 'app'), vids.filter(v => v.audio && deVid(tramos, v).some(t => t.sil)).map(v => v.file)); } catch (e) { /* sin detector de voz: con los segundos de la transcripción */ }
    for (const v of vids.filter(v => deVid(tramos, v).some(t => t.sil))) {
      try { txs.set(v.file, findTranscript(v.file, v === vid ? g.transcripcion : null, deVid(tramos, v).map(t => [t.desde, t.hasta]))); } catch (e) { if (!Array.isArray(g.subtitulos)) throw e; }
    }
    tramos = await quitarSilencios(tramos, vid, txs, g.ritmo, avisos);
    off = tramos.reduce((s, t) => s + t.len, 0);
  } else if (g.ritmo === 'dinamico') avisos.push('«ritmo»: "dinamico" solo hace algo junto con «silencios».');
  for (const v of vids) aplicarSujeto(deVid(tramos, v), v);
  const dur = off;
  if (dividida && g.apoyo) avisos.push('«apoyo» no vale con el formato "dividida": se ignora.');
  const apoyos = await parseApoyos(dividida ? undefined : g.apoyo, tramos, vid, sonda, prof, avisos); // F-8: planos de apoyo sobre la voz de un tramo
  if (dur > MAX_SHORT) throw new Error(`El short dura ${s1(dur)} s: el máximo son ${MAX_SHORT} s (3 minutos).`);
  if (dur < 10) avisos.push(`El short dura solo ${s1(dur)} s.`);
  // subtítulos: los del guion, ninguno (false) o la transcripción .srt del vídeo
  let frases = null, fuente = null;
  if (Array.isArray(g.subtitulos)) {
    const vf = []; for (const f of g.subtitulos) { try { vf.push(f && f.video ? (await sonda(f.video)).file : vid.file); } catch (e) { vf.push(null); } } // «video» opcional en cada frase (por defecto, el principal)
    frases = g.subtitulos.map((f, i) => {
      if (!f || !Number.isFinite(+f.desde) || !Number.isFinite(+f.hasta) || !String(f.texto || '').trim() || !vf[i]) { avisos.push(`subtitulos[${i}]: necesita «desde», «hasta» (segundos del vídeo) y «texto»${f && f.video && !vf[i] ? ' (y el «video» tiene que existir)' : ''}: se ignora.`); return null; }
      return { desde: +f.desde, hasta: Math.max(+f.hasta, +f.desde + 0.1), texto: String(f.texto), v: vf[i] };
    }).filter(Boolean);
    fuente = 'el guion';
  } else if (g.subtitulos !== false) {
    const todas = [], fuentes = [];
    for (const v of vids) {
      const tr = txs.get(v.file) || findTranscript(v.file, v === vid ? g.transcripcion : null, deVid(tramos, v).map(t => [t.desde, t.hasta]));
      if (tr) avisos.push(...tr.avisos);
      if (tr && tr.frases) { todas.push(...tr.frases.map(f => ({ ...f, v: v.file }))); fuentes.push(path.basename(tr.file)); }
      else avisos.push(`Sin subtítulos${vids.length > 1 ? ` de «${path.basename(v.file)}»` : ''}: el guion no trae «subtitulos», no hay una transcripción guardada de este vídeo (hazla con transcribir_medio) y junto al vídeo no hay un .srt con tiempos.`);
    }
    if (todas.length) { frases = todas; fuente = fuentes.join(' + '); }
  }
  // textos rehechos: lo que se lee en el plano original, escrito de nuevo encima del short (segundos del vídeo)
  const textos = [], vtx = [], textosG = [...(Array.isArray(g.textos) ? g.textos : []), ...(g.gpx ? rotulosGpx(g, tramos, avisos, esMarca && !esIA) : [])]; // P.4: «gpx» añade el rótulo km · altitud
  for (const x of textosG) { try { vtx.push(x && x.video ? (await sonda(x.video)).file : vid.file); } catch (e) { vtx.push(null); } } // «video» opcional en cada rótulo (por defecto, el principal)
  textosG.forEach((x, i) => {
    const w = `textos[${i}]`, iaSerie = esIA && x && x.estilo === 'serie' && String(x.texto || '').trim(); // la serie va de principio a fin: no necesita «desde» ni «hasta»
    if (!iaSerie && (!x || !String(x.texto || '').trim() || !Number.isFinite(+x.desde) || !Number.isFinite(+x.hasta) || +x.hasta <= +x.desde || !vtx[i])) { avisos.push(`${w}: necesita «texto», «desde» y «hasta» (segundos del vídeo)${x && x.video && !vtx[i] ? ' y un «video» que exista' : ''}: se ignora.`); return; }
    const pieces = [];
    for (const tr of iaSerie ? [] : tramos) {
      if (vtx[i] && tr.vid.file !== vtx[i]) continue;
      const a = Math.max(+x.desde, tr.desde), b = Math.min(+x.hasta, tr.hasta);
      if (b - a < 0.05) continue;
      const ps = tr.off + a - tr.desde, pe = tr.off + b - tr.desde, last = pieces[pieces.length - 1];
      if (last && Math.abs(last.e - ps) < 0.06) last.e = pe; else pieces.push({ s: ps, e: pe });
    }
    if (iaSerie) pieces.push({ s: 0, e: dur }); // la serie está desde el primer fotograma hasta el final
    if (!pieces.length) { avisos.push(`${w}: no cae dentro de ningún tramo: se ignora.`); return; }
    const hex = v => /^#[0-9a-f]{6}$/i.test(String(v));
    // Fase H: con el kit burbujas, los estilos son gancho, mensaje, serie y rótulo; los de Mi canal (caja, titulo, lugar) se cambian por el equivalente más cercano
    const estIA = !esIA ? null : ['gancho', 'mensaje', 'serie'].includes(x.estilo) ? x.estilo : x.estilo === 'caja' || x.estilo === 'titulo' ? 'gancho' : 'rotulo';
    if (esIA && ['caja', 'titulo', 'lugar'].includes(x.estilo)) avisos.push(`${w}: el estilo "${x.estilo}" es de Mi canal: con el kit burbujas se usa "${estIA}" (los estilos son gancho, mensaje, serie y rotulo).`);
    if (estIA === 'gancho' && pieces[0].s > 0) pieces[0].s = 0; // el gancho está desde el primer fotograma, como la pieza de la app
    const estilo = esIA ? estIA : x.estilo === 'caja' || (esMarca && x.estilo === 'titulo') ? 'caja' : esMarca && x.estilo === 'lugar' ? 'lugar' : 'rotulo';
    if (x.caja != null && x.caja !== false && !hex(x.caja)) avisos.push(`${w}: «caja» tiene que ser un color #RRGGBB: se ignora.`);
    // "caja" (estilo): texto blanco sobre una caja del color de «color» (rojo por defecto); «caja» da el color de la caja a cualquier rótulo
    const caja = hex(x.caja) ? x.caja : estilo === 'caja' ? (hex(x.color) ? x.color : '#E62117') : null;
    const fill = estilo === 'caja' ? '#FFFFFF' : hex(x.color) ? x.color : '#FFFFFF';
    // con la marca: título de arriba (56 px, al 11 % del alto), lugar (67 px, a la izquierda, hacia el 56 %) y rótulo (76 px); el estilo de siempre: 84 px, al 20 %
    // con el kit burbujas (src/model/marca-piezas.js): gancho 64 px al 24 % del alto, mensaje 46 px al 60 %, serie 44 px a la izquierda (6 %) al 8 % y rótulo 64 px al 20 %
    const d = esIA ? { gancho: { x: 0.5, y: 0.24, size: 64 }, mensaje: { x: 0.5, y: 0.6, size: 46 }, serie: { x: 0.06, y: 0.08, size: 44 }, rotulo: { x: 0.5, y: 0.2, size: 64 } }[estilo]
      : !esMarca ? { x: 0.5, y: 0.2, size: 84 } : estilo === 'caja' ? { x: 0.5, y: 0.11, size: 56 } : estilo === 'lugar' ? { x: 0.05, y: 0.56, size: 67 } : { x: 0.5, y: 0.2, size: 76 };
    const t = { texto: String(x.texto), x: clamp(x.x != null ? +x.x : d.x, 0, 1), y: clamp(x.y != null ? +x.y : d.y, 0, 1), size: clamp(+x.tamano || d.size, 30, 200), estilo, fill, caja, xDado: x.x != null,
      alinear: ['izquierda', 'derecha'].includes(x.alinear) ? x.alinear : estilo === 'serie' || (estilo === 'lugar' && x.x == null) ? 'izquierda' : 'centro', borde: x.borde != null && Number.isFinite(+x.borde) ? clamp(+x.borde, 0, 30) : null,
      ...(x.texto2 != null && String(x.texto2).trim() ? { texto2: String(x.texto2) } : {}) };
    const yMax = +(1 - prof.abajo - 0.07).toFixed(2);
    if ((t.y < prof.arriba || t.y > yMax) && !(esMarca && x.y == null)) avisos.push(`${w}: «y» ${t.y} queda en lo que tapa la interfaz de ${prof.nombre} (usa ${prof.arriba}–${yMax}).`);
    pieces.forEach(pc => textos.push({ ...t, ...pc }));
  });
  // Fase H: «serie»: "#03" (o 3) pone el número de la serie arriba a la izquierda, desde el primer fotograma hasta el final, sin escribir el rótulo
  if (g.serie != null && g.serie !== false && String(g.serie).trim() !== '') {
    if (!esIA) avisos.push('«serie» solo vale con "marca":"burbujas": se ignora.');
    else {
      const sr = String(g.serie).trim(), txt = (/^\d+$/.test(sr) ? '#' + sr.padStart(2, '0') : sr).slice(0, 12);
      for (let j = textos.length - 1; j >= 0; j--) if (textos[j].estilo === 'serie') textos.splice(j, 1); // la opción «serie» manda sobre un rótulo de serie suelto
      textos.push({ texto: txt, s: 0, e: dur, x: 0.06, y: 0.08, size: 44, estilo: 'serie', fill: '#FFFFFF', caja: null, xDado: false, alinear: 'izquierda', borde: null });
    }
  }
  const pub = g.publicacion && typeof g.publicacion === 'object' ? g.publicacion : null;
  const nombre = libId(g.nombre || path.basename(vid.file, path.extname(vid.file))).slice(0, 50) || 'short';
  if (avisoEstilo) avisos.push(avisoEstilo);
  const color = /^#[0-9a-f]{6}$/i.test(String(g.color_resaltado)) ? g.color_resaltado : esIA ? kitMarca(KIT_IA).colores.cian : esMarca ? kitMarca().colores.cianClaro : '#FFD400';
  const subEstilo = parseSubEstilo(g.subtitulos_estilo, prof, { avisos, font: esIA ? 'Nunito Black' : esMarca ? 'Bricolage Grotesque' : shortFont().name, colorGuion: color, marca: esMarca && !esIA, ia: esIA });
  const voz = parseVoz(g.voz, avisos), musica = parseMusica(g.musica, dur, avisos), kc = kitMarca(kitId).colores;
  return { vid, vids, apoyos, tramos, dur, frases, fuente, textos, pub, nombre, color, prof, subEstilo, voz, musica, avisos, marca: esMarca && !esIA, kit: kitId, ia: esIA, fondo: esIA ? kc.moradoNoche : kc.tinta,
    dividida: dividida ? { camara: vid, pantalla, desfase, sincro } : null };
}

/* ---------- planos de apoyo (F-8): b-roll sobre la voz de un tramo ----------
   apoyo: [{ video?, desde, hasta, sobre, en?, encuadre?, x?, y?, zoom?, zona?, tapar? }]. «sobre» es el tramo del guion (0 = el primero) cuya voz acompaña;
   «en» los segundos, dentro de ese tramo, donde entra el plano (0 por defecto). La imagen del apoyo tapa la del tramo; la voz sigue. Devuelve planos con
   off/len en segundos del short (el tramo ya sin silencios). Solo recorte, entero o zona, y sin solaparse entre sí. */
async function parseApoyos(lista, tramos, vid, sonda, prof, avisos) {
  if (lista === undefined || lista === null || lista === false) return [];
  if (!Array.isArray(lista)) throw new Error('El guion tiene errores:\n- «apoyo» tiene que ser una lista de { video, desde, hasta, sobre }.');
  if (lista.length > 40) throw new Error('Máximo 40 planos de apoyo.');
  const errs = [], out = [], nGuion = Math.max(...tramos.map(t => t.gi)) + 1;
  for (const [j, a] of lista.entries()) {
    const w = `apoyo[${j}]`;
    if (!a || typeof a !== 'object') { errs.push(`${w}: tiene que ser un objeto { video, desde, hasta, sobre }.`); continue; }
    let v; try { v = a.video ? await sonda(a.video) : vid; } catch (e) { errs.push(`${w}: ${e.message}`); continue; }
    const desde = +a.desde, hasta = Math.min(+a.hasta, v.dur);
    if (!Number.isFinite(desde) || !Number.isFinite(hasta) || desde < 0 || hasta - desde < 0.1) { errs.push(`${w}: «desde» y «hasta» tienen que ser segundos del vídeo (0–${s1(v.dur)}) con hasta > desde.`); continue; }
    const sobre = a.sobre === undefined || a.sobre === null || a.sobre === '' ? NaN : +a.sobre, subs = tramos.filter(t => t.gi === sobre);
    if (!Number.isInteger(sobre) || !subs.length) { errs.push(`${w}: «sobre» tiene que ser el número del tramo del guion al que acompaña (0 a ${nGuion - 1}).`); continue; }
    const ini = subs[0].off, fin = subs[subs.length - 1].off + subs[subs.length - 1].len, en = Math.max(0, Number.isFinite(+a.en) ? +a.en : 0), start = ini + en;
    if (start > fin - 0.1) { errs.push(`${w}: «en» (${s1(en)} s) cae fuera del tramo ${sobre}, que dura ${s1(fin - ini)} s${subs.length > 1 ? ' ya sin silencios' : ''}.`); continue; }
    const len = Math.min(hasta - desde, fin - start);
    if (hasta - desde > fin - start + 0.05) avisos.push(`${w}: dura ${s1(hasta - desde)} s y al tramo ${sobre} le quedan ${s1(fin - start)} s desde «en»: se corta ahí.`);
    const modo = a.encuadre || 'recorte';
    if (!['recorte', 'entero', 'zona'].includes(modo)) { errs.push(`${w}: «encuadre» del apoyo tiene que ser recorte, entero o zona.`); continue; }
    const p = { j, i: j, vid: v, desde, hasta: desde + len, len, off: start, sobre, prof, modo, x: clamp(a.x != null ? +a.x : 0.5, 0, 1), y: clamp(a.y != null ? +a.y : 0.5, 0, 1), zoom: clamp(+a.zoom || 1, 1, 4), apoyo: true };
    if (modo === 'zona') { p.zona = parseZona(a.zona, v); if (!p.zona) { errs.push(`${w}: «zona» tiene que ser [x, y, w, h] (fracciones 0–1 del plano).`); continue; } }
    if (a.tapar != null) { const l = Array.isArray(a.tapar) && Array.isArray(a.tapar[0]) ? a.tapar : [a.tapar]; p.tapar = l.map(z => parseZona(z, v)); if (p.tapar.some(z => !z)) { errs.push(`${w}: «tapar» tiene que ser [x, y, w, h] o una lista de ellos.`); continue; } }
    if (a.seguir) avisos.push(`${w}: «seguir» no vale en un plano de apoyo: se ignora.`);
    out.push(p);
  }
  out.sort((a, b) => a.off - b.off);
  out.forEach((p, k) => { if (k && p.off < out[k - 1].off + out[k - 1].len - 0.05) errs.push(`apoyo[${p.j}] se solapa con apoyo[${out[k - 1].j}]: dos planos de apoyo no pueden estar a la vez.`); });
  if (errs.length) throw new Error('El guion tiene errores:\n- ' + errs.join('\n- '));
  return out;
}
/* ---------- subtítulos palabra a palabra (.ass para libass) ---------- */
/* reparte cada frase en palabras (por su longitud) y las pasa a tiempos del short a través de los cortes */
function shortWords(frases, tramos) {
  const out = [];
  frases.forEach((f, fi) => {
    // con Whisper cada palabra trae su tiempo: se usa tal cual en vez de repartirlo por el largo de las palabras
    if (Array.isArray(f.palabras) && f.palabras.length) {
      for (const p of f.palabras) {
        const s = p.desde, e = Math.max(p.hasta, p.desde + 0.05), mid = (s + e) / 2, tr = tramos.find(x => mid >= x.desde && mid < x.hasta && (!f.v || !x.vid || x.vid.file === f.v));
        if (tr) out.push({ w: p.texto, frase: fi, s: tr.off + Math.max(s, tr.desde) - tr.desde, e: tr.off + Math.min(e, tr.hasta) - tr.desde });
      }
      return;
    }
    const words = f.texto.split(/\s+/).filter(Boolean);
    const weight = w => w.replace(/[^\p{L}\p{N}]/gu, '').length + 2 + (/[.,;:?!…]$/.test(w) ? 2 : 0);
    const total = words.reduce((s, w) => s + weight(w), 0) || 1;
    let t = f.desde;
    words.forEach(w => {
      const s = t, e = t + (f.hasta - f.desde) * weight(w) / total; t = e;
      const mid = (s + e) / 2, tr = tramos.find(x => mid >= x.desde && mid < x.hasta && (!f.v || !x.vid || x.vid.file === f.v));
      if (tr) out.push({ w, frase: fi, s: tr.off + Math.max(s, tr.desde) - tr.desde, e: tr.off + Math.min(e, tr.hasta) - tr.desde });
    });
  });
  return out.sort((a, b) => a.s - b.s);
}
/* grupos de 2–4 palabras: se corta en los signos de puntuación, en las pausas y al cambiar de frase */
function wordGroups(words, modo = 'clasico') {
  const groups = []; let g = null;
  words.forEach((w, i) => {
    const prev = words[i - 1], chars = g ? g.reduce((s, x) => s + x.w.length + 1, 0) : 0;
    // Fase G: la marca agrupa palabra a palabra (buildChunks 'palabra' del kit): hasta 2 palabras o 10 caracteres
    if (modo === 'palabra') { if (g && (g.length >= 2 || w.frase !== prev.frase || w.s - prev.e > 0.3 || /[.,;:?!…]["»)]?$/.test(prev.w) || chars + w.w.length > 10)) g = null; if (!g) groups.push(g = []); g.push(w); return; }
    // Fase H: el kit de la IA agrupa de 2 a 4 palabras o hasta 24 letras (agruparCues con agrupar { maxPal: 4, maxCar: 24 }) y corta tras la puntuación
    if (modo === 'ia') { if (g && (g.length >= 4 || w.frase !== prev.frase || w.s - prev.e > 0.3 || /[.,;:?!…]["»)]?$/.test(prev.w) || chars + w.w.length > 24)) g = null; if (!g) groups.push(g = []); g.push(w); return; }
    if (!g || g.length >= 4 || w.frase !== prev.frase || w.s - prev.e > 0.3 || /[.,;:?!…]$/.test(prev.w) || (g.length >= 2 && chars + w.w.length > 18)) groups.push(g = []);
    g.push(w);
  });
  return groups;
}
const assTime = t => { const cs = Math.max(0, Math.round(t * 100)), p = n => String(n).padStart(2, '0'); return `${Math.floor(cs / 360000)}:${p(Math.floor(cs / 6000) % 60)}:${p(Math.floor(cs / 100) % 60)}.${p(cs % 100)}`; };
const assColor = hex => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}&`.toUpperCase();
const assText = w => w.toLocaleUpperCase('es').replace(/[.,;:…]+$/, '').replace(/[{}\\]/g, '');
/* Estilo de los subtítulos (guion.subtitulos_estilo). Por defecto: Anton 104 blanca SIN contorno y con una sombra suave.
   Sombra 5 px en negro al 70 % de opacidad: con el contorno de 9 px quitado, es lo mínimo que separa el blanco de un cielo o
   de nieve claros sin que se note como "borde"; en fondos oscuros no molesta. */
const SUB_MARCA = { tamano: 76, relleno: '#FFFFFF', borde: 0, sombra: 5, resaltado: 'color', get color_resaltado() { return kitMarca().colores.cianClaro; }, posicion: 0.68 }; // Fase G: kit de marca sobre 1080×1920
const SUB_IA = { tamano: 80, relleno: '#FFFFFF', borde: null, sombra: 5, resaltado: 'color', get color_resaltado() { return kitMarca(KIT_IA).colores.cian; }, posicion: 0.33 }; // Fase H: kit Burbujas; borde: .12 em, el contorno morado noche
const SUB_DEFAULT = { fuente: null, tamano: 104, relleno: '#FFFFFF', borde: 0, sombra: 5, caja: null, resaltado: 'color', color_resaltado: '#FFD400', posicion: null };
function parseSubEstilo(raw, prof, { avisos = [], font = 'Anton', colorGuion = null, marca = false, ia = false } = {}) {
  const D = ia ? SUB_IA : marca ? SUB_MARCA : SUB_DEFAULT;
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}, hex = v => /^#[0-9a-f]{6}$/i.test(String(v));
  if (raw != null && raw !== false && (typeof raw !== 'object' || Array.isArray(raw))) avisos.push('«subtitulos_estilo» tiene que ser un objeto: se usa el estilo por defecto.');
  const col = (k, def) => { if (r[k] == null) return def; if (hex(r[k])) return r[k]; avisos.push(`subtitulos_estilo.${k}: "${r[k]}" no es un color #RRGGBB: se usa ${def}.`); return def; };
  const num = (k, def, lo, hi) => { if (r[k] == null) return def; const n = +r[k]; if (Number.isFinite(n)) return clamp(n, lo, hi); avisos.push(`subtitulos_estilo.${k}: tiene que ser un número.`); return def; };
  let resaltado = r.resaltado == null ? D.resaltado : String(r.resaltado);
  if (!['color', 'caja', 'ninguno'].includes(resaltado)) { avisos.push(`subtitulos_estilo.resaltado: "${resaltado}" no vale (color, caja o ninguno): se usa color.`); resaltado = 'color'; }
  const caja = r.caja == null || r.caja === false ? null : col('caja', null);
  const e = { fuente: r.fuente ? String(r.fuente) : font, tamano: num('tamano', D.tamano, 30, 220), relleno: col('relleno', D.relleno),
    borde: 0, sombra: num('sombra', caja ? 0 : D.sombra, 0, 20), caja, resaltado,
    color_resaltado: col('color_resaltado', colorGuion || D.color_resaltado) };
  // Fase G: con la marca, minúsculas normales y sombra difusa (con caja o resalte en caja vale el dibujo de siempre, pero con las letras de la marca)
  e.marca = marca || ia; e.suave = marca && !ia && !caja && resaltado !== 'caja'; e.ia = ia;
  e.borde = num('borde', D.borde == null ? +(0.12 * e.tamano).toFixed(1) : D.borde, 0, 30); // IA: el contorno morado noche mide .12 em
  const propias = ia ? ['Nunito Black', 'Nunito', 'Nunito ExtraBold'] : marca ? ['Anton', 'Bricolage Grotesque', 'IBM Plex Mono'] : [font];
  if (r.fuente && !propias.includes(String(r.fuente))) avisos.push(`subtitulos_estilo.fuente: solo se incluye ${propias.join(', ')}; "${r.fuente}" se usa únicamente si está instalada en el ordenador (si no, sale otra por defecto).`);
  // posición vertical (0–1) del CENTRO del bloque de subtítulos; por defecto, apoyado en el margen inferior de la plataforma
  const def = marca || ia ? D.posicion : (prof.subBottom - e.tamano * 0.6) / SH;
  e.posicion = r.posicion == null ? def : num('posicion', def, 0, 1);
  if (r.posicion != null) {
    const lo = prof.arriba + (e.tamano * 0.6) / SH, hi = (prof.subBottom - e.tamano * 0.6) / SH;
    if (e.posicion < lo || e.posicion > hi) { avisos.push(`subtitulos_estilo.posicion ${+e.posicion.toFixed(2)} invade lo que tapa la interfaz de ${prof.nombre}: se deja en ${+clamp(e.posicion, lo, hi).toFixed(2)} (usa ${+lo.toFixed(2)}–${+hi.toFixed(2)}).`); e.posicion = clamp(e.posicion, lo, hi); }
  }
  return e;
}
/* márgenes SIMÉTRICOS de los subtítulos: si el bloque cruza la columna de botones de la plataforma, se estrecha a los dos lados por igual */
function subMargin(e, prof) {
  const cy = e.posicion * SH, top = cy - e.tamano * 1.1, bottom = cy + e.tamano * 0.6;
  const cruza = bottom > prof.derechaDesde * SH && top < prof.subBottom;
  return cruza ? Math.round(SW * prof.derecha) + 10 : 60;
}
/* ---------- Fase G: kit de marca (Mi canal) en los shorts ----------
   Sale de docs/marca/kit.json. Los textos se dibujan con libass: las cajas y las líneas discontinuas son dibujos (\\p1) y el ancho de cada texto se
   mide en el propio .ttf (sin kerning), porque libass no sabe "poner una caja del tamaño del texto". */
const KIT_BASE = { nombre: 'Mi canal', usuario: '@micanal', colores: { cianOscuro: '#1D2B53', cianClaro: '#FFD166', papel: '#F5F5F0', tinta: '#14182B', etiqueta: '#3A4A7A', textoCaja: '#FBFBF8', panel: 'rgba(17,25,50,.82)', blanco: '#FFFFFF' } };
/* Fase H (conector 3.19.0): hay dos kits. 'principal' (el de siempre) e 'burbujas' (TikTok: Nunito, morado noche y cian). */
const KIT_CO = 'principal', KIT_IA = 'burbujas', KITS_MARCA = [KIT_CO, KIT_IA];
const KIT_IA_BASE = { id: KIT_IA, nombre: 'Burbujas', usuario: '@micanal', colores: { moradoNoche: '#10243E', moradoVivo: '#E4572E', cian: '#76E5B1', lila: '#F1F7F4', tinta: '#0B1626', blanco: '#FFFFFF' } };
/** el id de un kit a partir de lo que pase Claude («marca»): admite el id o un alias corto; null si no es de ninguno */
function idKitMarca(v) {
  const m = String(v == null ? '' : v).trim().toLowerCase();
  if (KITS_MARCA.includes(m)) return m;
  for (const [id, k] of Object.entries(ajustes().marca || {})) if (KITS_MARCA.includes(id) && Array.isArray(k.alias) && k.alias.some(a => String(a).toLowerCase() === m)) return id; // un nombre antiguo suyo
  return null;
}
/** carpeta donde la app deja sus kits (app\\exportados), o null si no hay app */
function exportadosDir() { try { return path.join(appDir(), 'app', 'exportados'); } catch (e) { return null; } }
/** El kit de marca `id` (por defecto, Mi canal). Se lee, por orden: BEAGU_KIT_MARCA (solo el principal), el que la app deja en
 *  exportados\\kits-de-marca\\<id>.json (y, el de Mi canal, también exportados\\kit-de-marca.json), el que va empaquetado con el conector
 *  (kits-de-marca\\<id>.json) y el de docs\\marca. Con `archivo` dice de dónde salió (null: los valores por defecto del conector). */
function kitMarca(id = KIT_CO) {
  const k = kitDeArchivo(id), suyo = suyoDe(k.id === KIT_IA ? KIT_IA : KIT_CO); if (!suyo || k.guardado) { delete k.guardado; return k; } // lo que ha guardado en «Kit de marca» manda
  return { ...conSuyo(k, suyo), archivo: 'tus ajustes' };
}
const suyoDe = id => (ajustes().marca || {})[id];
/** un kit con el nombre, el usuario y los colores de los ajustes */
function conSuyo(k, suyo) {
  const colores = { ...k.colores }; for (const [c, v] of Object.entries((suyo && suyo.colores) || {})) if (c in colores && /^(#[0-9a-f]{6}$|rgba?\()/i.test(String(v))) colores[c] = String(v);
  return { ...k, ...(suyo && suyo.nombre ? { nombre: suyo.nombre } : {}), ...(suyo && suyo.usuario ? { usuario: suyo.usuario } : {}), colores };
}
function kitDeArchivo(id = KIT_CO) {
  if (!KITS_MARCA.includes(id)) throw new Error(`«marca» "${id}" no existe: usa ${KITS_MARCA.map(k => `"${k}"`).join(' o ')}.`);
  const ia = id === KIT_IA, base = conSuyo(ia ? KIT_IA_BASE : KIT_BASE, suyoDe(id)), ex = exportadosDir(), cands = [];
  if (!ia) cands.push(process.env.BEAGU_KIT_MARCA);
  if (ex) { cands.push(path.join(ex, 'kits-de-marca', id + '.json')); if (!ia) cands.push(path.join(ex, 'kit-de-marca.json')); }
  cands.push(path.join(__dirname, '..', 'kits-de-marca', id + '.json'));
  if (!ia) cands.push(path.join(__dirname, '..', 'kit-de-marca.json'));
  cands.push(path.join(__dirname, '..', '..', 'docs', 'marca', ia ? 'burbujas.json' : 'kit.json'));
  const hex = v => /^#[0-9a-f]{6}$/i.test(String(v));
  for (const f of cands.filter(Boolean)) {
    const j = readJson(f, null);
    if (!j || typeof j !== 'object' || !j.colores) continue;
    const colores = { ...base.colores };
    for (const [k, v] of Object.entries(j.colores)) if (k in colores && (k === 'panel' ? /^rgba?\(/.test(String(v)) : hex(v))) colores[k] = String(v);
    return { ...base, ...j, ...(ia ? { id } : {}), colores, archivo: f, ...(f === process.env.BEAGU_KIT_MARCA || (ex && f.startsWith(ex)) ? { guardado: true } : {}) };
  }
  return { ...base, archivo: null };
}
const MARCA_FUENTES = { // familia en libass → archivo; `negrita`: la única cara del archivo es la Bold
  'Bricolage Grotesque': { archivo: 'BricolageGrotesque-Bold.ttf', negrita: true },
  'Bricolage Grotesque ExtraBold': { archivo: 'BricolageGrotesque-ExtraBold.ttf', negrita: false },
  'IBM Plex Mono Medium': { archivo: 'IBMPlexMono-Medium.ttf', negrita: false },
  'IBM Plex Mono SemiBold': { archivo: 'IBMPlexMono-SemiBold.ttf', negrita: false },
  // Nunito (kit Burbujas): TTF estáticos 700, 800 y 900 sacados de la Nunito variable de google/fonts (licencia OFL)
  'Nunito': { archivo: 'Nunito-Bold.ttf', negrita: true },
  'Nunito ExtraBold': { archivo: 'Nunito-ExtraBold.ttf', negrita: false },
  'Nunito Black': { archivo: 'Nunito-Black.ttf', negrita: false },
};
function fuentesDir() {
  const cands = [path.join(__dirname, '..', 'fuentes')];
  try { cands.push(path.join(appDir(), 'app', 'conector', 'fuentes')); } catch (e) { /* sin app */ }
  return cands.find(d => { try { return fs.existsSync(path.join(d, 'BricolageGrotesque-Bold.ttf')); } catch (e) { return false; } }) || null;
}
const FUENTE_ALIAS = { 'IBM Plex Mono': 'IBM Plex Mono Medium' };
const fuenteMarca = nombre => { const fam = FUENTE_ALIAS[nombre] || nombre, f = MARCA_FUENTES[fam]; return `\\fn${fam}${f ? (f.negrita ? '\\b1' : '\\b0') : ''}`; };
/* medidas de un .ttf: unidades por em, ascenso/descenso de Windows (los que usa libass) y de hhea (los que usa un navegador), y el avance de cada letra */
const TTF_CACHE = new Map();
function ttfMedidas(file) {
  if (TTF_CACHE.has(file)) return TTF_CACHE.get(file);
  let out = null;
  try {
    const b = fs.readFileSync(file), tabs = {};
    for (let i = 0, n = b.readUInt16BE(4); i < n; i++) tabs[b.toString('latin1', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16);
    const upm = b.readUInt16BE(tabs.head + 18), winAsc = b.readUInt16BE(tabs['OS/2'] + 74), winDesc = b.readUInt16BE(tabs['OS/2'] + 76), hAsc = b.readInt16BE(tabs.hhea + 4), hDesc = b.readInt16BE(tabs.hhea + 6);
    const nh = b.readUInt16BE(tabs.hhea + 34), adv = g => b.readUInt16BE(tabs.hmtx + 4 * Math.min(g, nh - 1));
    const cm = tabs.cmap, map = new Map();
    for (let i = 0, n = b.readUInt16BE(cm + 2); i < n; i++) {
      const pid = b.readUInt16BE(cm + 4 + i * 8), eid = b.readUInt16BE(cm + 6 + i * 8), o = cm + b.readUInt32BE(cm + 8 + i * 8), fmt = b.readUInt16BE(o);
      if (!((pid === 3 && (eid === 1 || eid === 10)) || pid === 0)) continue;
      if (fmt === 4) {
        const sc = b.readUInt16BE(o + 6) / 2, ends = o + 14, starts = ends + sc * 2 + 2, deltas = starts + sc * 2, ranges = deltas + sc * 2;
        for (let s = 0; s < sc; s++) {
          const end = b.readUInt16BE(ends + s * 2), st = b.readUInt16BE(starts + s * 2), dl = b.readInt16BE(deltas + s * 2), ro = b.readUInt16BE(ranges + s * 2);
          for (let c = st; c <= end && c < 0xFFFF; c++) { const g = ro ? b.readUInt16BE(ranges + s * 2 + ro + (c - st) * 2) : c; if (g) map.set(c, (g + dl) & 0xFFFF); }
        }
      } else if (fmt === 12) {
        for (let k = 0, ng = b.readUInt32BE(o + 12); k < ng; k++) { const st = b.readUInt32BE(o + 16 + k * 12), en = b.readUInt32BE(o + 20 + k * 12), g0 = b.readUInt32BE(o + 24 + k * 12); for (let c = st; c <= en; c++) map.set(c, g0 + c - st); }
      }
    }
    out = { upm, winAsc: winAsc / upm, winDesc: winDesc / upm, hAsc: hAsc / upm, hDesc: -hDesc / upm, ancho: s => { let w = 0; for (const ch of String(s)) w += adv(map.get(ch.codePointAt(0)) || 0); return w / upm; } };
  } catch (e) { out = null; }
  TTF_CACHE.set(file, out);
  return out;
}
/* medidas de una familia de la marca (si no hay archivo, unas por defecto: el dibujo sale algo desajustado, pero sale) */
function medidasMarca(fam) {
  const f = MARCA_FUENTES[FUENTE_ALIAS[fam] || fam], d = fuentesDir(), m = f && d ? ttfMedidas(path.join(d, f.archivo)) : null;
  return m || { winAsc: 1.16, winDesc: 0.4, hAsc: 0.93, hDesc: 0.27, ancho: s => String(s).length * 0.56 };
}
const assTextMarca = w => String(w).replace(/[.,;:…]+$/, '').replace(/[{}\\]/g, '');
const rgbaDe = css => { const m = String(css).match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?/); const h = n => (+n).toString(16).padStart(2, '0'); return m ? { hex: `#${h(m[1])}${h(m[2])}${h(m[3])}`.toUpperCase(), a: m[4] == null ? 1 : +m[4] } : { hex: '#062831', a: 0.82 }; };
const assAlpha = op => `&H${Math.round((1 - clamp(op, 0, 1)) * 255).toString(16).toUpperCase().padStart(2, '0')}&`;
/* dibujos ASS (coordenadas absolutas de pantalla, con \\an7\\pos(0,0)): rectángulo con esquinas redondeadas, rectángulo y polígono */
const dr = n => Math.round(n * 10) / 10;
function dibRedondo(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2); const k = r * 0.5523, X = x + w, Y = y + h;
  return `m ${dr(x + r)} ${dr(y)} l ${dr(X - r)} ${dr(y)} b ${dr(X - r + k)} ${dr(y)} ${dr(X)} ${dr(y + r - k)} ${dr(X)} ${dr(y + r)} l ${dr(X)} ${dr(Y - r)} b ${dr(X)} ${dr(Y - r + k)} ${dr(X - r + k)} ${dr(Y)} ${dr(X - r)} ${dr(Y)} l ${dr(x + r)} ${dr(Y)} b ${dr(x + r - k)} ${dr(Y)} ${dr(x)} ${dr(Y - r + k)} ${dr(x)} ${dr(Y - r)} l ${dr(x)} ${dr(y + r)} b ${dr(x)} ${dr(y + r - k)} ${dr(x + r - k)} ${dr(y)} ${dr(x + r)} ${dr(y)}`;
}
const dibRect = (x, y, w, h) => `m ${dr(x)} ${dr(y)} l ${dr(x + w)} ${dr(y)} ${dr(x + w)} ${dr(y + h)} ${dr(x)} ${dr(y + h)}`;
const dibPoli = pts => `m ${pts.map(p => `${dr(p[0])} ${dr(p[1])}`).join(' l ')}`;
/* línea discontinua (trazo .3 em, hueco .22 em, grosor .07 em) de x a x+w con su borde inferior en yBase */
function dibDashes(x, w, yBase, em) {
  const on = 0.3 * em, per = 0.52 * em, th = Math.max(2, 0.07 * em), out = [];
  for (let p = 0; p < w - 0.5; p += per) out.push(dibRect(x + p, yBase - th, Math.min(on, w - p), th));
  return out.join(' ');
}
/* perfil de montaña pequeño del kit (polilínea de 100×20) como tiras de 2 px, para x..x+w, alto h, su borde inferior en yBase */
function dibPerfil(x, w, h, yBase, grosor) {
  const P = [[0, 18], [12, 14], [20, 16], [32, 8], [42, 11], [55, 3], [66, 9], [78, 12], [90, 15], [100, 16]].map(([a, b]) => [x + a * w / 100, yBase - h + b * h / 20]), out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[i + 1], dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L * grosor / 2, ny = dx / L * grosor / 2;
    out.push(dibPoli([[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]]));
  }
  return out.join(' ');
}
const evDib = (layer, s, e, color, op, anim, d) => `Dialogue: ${layer},${assTime(s)},${assTime(e)},T,,0,0,0,,{\\an7${anim}\\bord0\\shad0\\blur0\\1c${assColor(color)}\\1a${assAlpha(op)}\\p1}${d}{\\p0}`;
/* entrada del kit (k-rise): sube .35 em mientras aparece, en `dur` s. (ox, oy): dónde acaba; los dibujos van en coordenadas de pantalla, con (0, 0) */
const animMarca = (em, dur, ox = 0, oy = 0, salida = 0.12) => { const ms = Math.round(dur * 1000); return `\\move(${Math.round(ox)},${Math.round(oy + 0.35 * em)},${Math.round(ox)},${Math.round(oy)},0,${ms})\\fad(${ms},${Math.round(salida * 1000)})`; };
/* texto con *palabra clave* en cian: trozos { t, hl } */
const trozosMarca = txt => String(txt).replace(/[{}\\]/g, '').split(/(\*[^*]+\*)/).filter(Boolean).map(p => (/^\*[^*]+\*$/.test(p) ? { t: p.slice(1, -1), hl: true } : { t: p, hl: false }));
const sinAsteriscos = txt => trozosMarca(txt).map(x => x.t).join('');
/* parte el texto en líneas que quepan en maxPx (las que ya traen salto de línea se respetan) */
function lineasMarca(txt, med, size, maxPx) {
  const out = [];
  for (const raw of String(txt).split(/\r?\n/)) {
    let cur = '';
    for (const w of raw.split(/\s+/).filter(Boolean)) {
      const t = cur ? cur + ' ' + w : w;
      if (cur && med.ancho(sinAsteriscos(t)) * size > maxPx) { out.push(cur); cur = w; } else cur = t;
    }
    if (cur) out.push(cur);
  }
  return out.length ? out : [''];
}
/* ancho en px de un texto de una línea (con el espaciado de −0,01 em de los títulos del kit) */
const anchoMarca = (med, size, txt, fsp = -0.01) => med.ancho(txt) * size + fsp * size * Array.from(txt).length;
/* un texto en libass: (x, y) es su esquina superior izquierda; en libass el cuadro de línea mide winAsc+winDesc em y el em es fs/(winAsc+winDesc) */
function evTexto(layer, s, e, x, y, size, fam, med, trozos, { anim = true, extra = '', fsp = -0.01, em = size, dur = 0.3, salida = 0.12 } = {}) {
  const fs = +(size * (med.winAsc + med.winDesc)).toFixed(1), body = trozos.map(p => `{\\1c${assColor(p.c)}}${p.t}`).join('');
  return `Dialogue: ${layer},${assTime(s)},${assTime(e)},T,,0,0,0,,{\\an7${anim ? animMarca(em, dur, x, y, salida) : `\\pos(${Math.round(x)},${Math.round(y)})`}${fuenteMarca(fam)}\\fs${fs}\\fsp${(fsp * size).toFixed(2)}\\bord0\\shad0\\blur0${extra}}${body}`;
}
/* rótulos del guion con la marca. Devuelve false si el rótulo no es de la marca (lo dibuja el estilo de siempre).
   caja → título de arriba (caja cian oscuro de esquinas redondeadas, texto claro y línea discontinua); lugar → panel de «lugar o ruta»; rotulo → blanco con sombra suave. */
function marcaTexto(t, K, ev, dur) {
  const C = K.colores, estilo = t.estilo, s = t.s, e = Math.min(dur, t.e);
  if (!['caja', 'lugar', 'rotulo'].includes(estilo)) return false;
  if (estilo === 'rotulo' && (t.fill !== '#FFFFFF' || t.borde != null || t.caja)) return false; // un rótulo con color o borde pedidos a mano se queda como lo pidió
  const medB = medidasMarca('Bricolage Grotesque'), medX = medidasMarca('Bricolage Grotesque ExtraBold'), medM = medidasMarca('IBM Plex Mono Medium');
  const cx = t.x * SW, cyc = t.y * SH, size = t.size;
  const xDe = w => (t.alinear === 'izquierda' ? cx : t.alinear === 'derecha' ? cx - w : cx - w / 2);
  if (estilo === 'rotulo') {
    const lines = lineasMarca(t.texto, medB, size, SW * 0.86), step = 1.08 * size, top = cyc - (lines.length * step) / 2;
    lines.forEach((ln, i) => {
      const tr = trozosMarca(ln), x = xDe(anchoMarca(medB, size, sinAsteriscos(ln))), y = top + i * step, negro = tr.map(p => ({ t: p.t, c: '#000000' }));
      ev.push(evTexto(0, s, e, x, y, size, 'Bricolage Grotesque', medB, negro, { extra: `\\bord${(size * 0.09).toFixed(1)}\\3c&H000000&\\1a&H78&\\3a&H78&\\blur${(size * 0.2).toFixed(1)}` }));
      ev.push(evTexto(0, s, e, x, y + size * 0.03, size, 'Bricolage Grotesque', medB, negro, { extra: `\\bord${(size * 0.02).toFixed(1)}\\3c&H000000&\\1a&H50&\\3a&H50&\\blur${(size * 0.05).toFixed(1)}` }));
      ev.push(evTexto(1, s, e, x, y, size, 'Bricolage Grotesque', medB, tr.map(p => ({ t: p.t, c: p.hl ? C.cianClaro : C.blanco }))));
    });
    return true;
  }
  if (estilo === 'caja') {
    const pt = 0.12 * size, pb = 0.27 * size, px = 0.55 * size, lh = 1.62 * size, boxH = (medB.hAsc + medB.hDesc) * size + pt + pb;
    const lines = lineasMarca(t.texto, medB, size, SW * 0.86 - 2 * px), top = cyc - ((lines.length - 1) * lh + boxH) / 2, mv = animMarca(size, 0.3);
    const caja = t.caja && t.caja !== '#E62117' ? t.caja : C.cianOscuro; // el rojo es el de la cinta de siempre: con la marca, cian oscuro
    lines.forEach((ln, i) => {
      const tw = anchoMarca(medB, size, sinAsteriscos(ln)), w = tw + 2 * px, left = xDe(w), y = top + i * lh;
      ev.push(evDib(1, s, e, caja, 1, mv, dibRedondo(left, y, w, boxH, 0.35 * size)));
      ev.push(evDib(2, s, e, C.cianClaro, 1, mv, dibDashes(left + px, w - 2 * px, y + boxH - 0.17 * size, size)));
      ev.push(evTexto(3, s, e, left + px, y + pt + (medB.hAsc - medB.winAsc) * size, size, 'Bricolage Grotesque', medB, trozosMarca(ln).map(p => ({ t: p.t, c: p.hl ? C.cianClaro : C.textoCaja }))));
    });
    return true;
  }
  // lugar: panel (cian oscuro al 82 %) con el triangulito de cumbre y el nombre, la línea fina, la altitud en mono y el perfil pequeño
  const panel = rgbaDe(C.panel), padX = 0.6 * size, nombre = sinAsteriscos(t.texto), alt = sinAsteriscos(t.texto2 || ''), sub = 0.42 * size, mv = animMarca(size, 0.3);
  const triW = 0.62 * size, triH = 0.54 * size, gap = 0.35 * size, nameW = anchoMarca(medX, size, nombre), altW = anchoMarca(medM, sub, alt, 0.05);
  const w = 2 * padX + Math.max(triW + gap + nameW, altW), row1 = (medX.hAsc + medX.hDesc) * size, row2 = (medM.hAsc + medM.hDesc) * sub;
  const h = 0.4 * size + row1 + (alt ? 0.3 * size + 0.03 * size + 0.3 * size + row2 : 0) + 0.45 * size, left = xDe(w), top = cyc - h / 2, yName = top + 0.4 * size;
  ev.push(evDib(1, s, e, panel.hex, panel.a, mv, dibRedondo(left, top, w, h, 0.3 * size)));
  ev.push(evDib(2, s, e, C.cianClaro, 1, mv, dibPoli([[left + padX + triW / 2, yName + (row1 - triH) / 2], [left + padX + triW, yName + (row1 + triH) / 2], [left + padX, yName + (row1 + triH) / 2]])));
  ev.push(evTexto(3, s, e, left + padX + triW + gap, yName + (medX.hAsc - medX.winAsc) * size, size, 'Bricolage Grotesque ExtraBold', medX, [{ t: nombre, c: C.blanco }]));
  if (alt) {
    const yLine = yName + row1 + 0.3 * size;
    ev.push(evDib(2, s, e, C.cianClaro, 0.5, mv, dibRect(left + padX, yLine, w - 2 * padX, Math.max(1.5, 0.03 * size))));
    ev.push(evTexto(3, s, e, left + padX, yLine + 0.33 * size + (medM.hAsc - medM.winAsc) * sub, sub, 'IBM Plex Mono Medium', medM, [{ t: alt, c: C.cianClaro }], { fsp: 0.05 }));
  }
  ev.push(evDib(2, s, e, C.cianClaro, 0.65, mv, dibPerfil(left + 0.6 * size, w - 1.2 * size, 0.45 * size, top + h - 0.15 * size, Math.max(2, 0.03 * size))));
  return true;
}
/* subtítulo de la marca: la palabra que suena en cian claro y, debajo, la sombra difusa en dos pasos. El grupo sube .35 em y aparece en 0,18 s
   (solo en su primera palabra; las demás cambian de color en el mismo sitio sin repetir la entrada) */
function marcaSubtitulo(g, wi, s, en, e, K, ev) {
  const C = K.colores, size = e.tamano, fam = FUENTE_ALIAS[e.fuente] || e.fuente, med = medidasMarca(fam), k = e.sombra / 5;
  const parts = g.map(x => assTextMarca(x.w)), x = SW / 2 - anchoMarca(med, size, parts.join(' ')) / 2, y = Math.round(e.posicion * SH) - (med.winAsc + med.winDesc) * size / 2;
  const hl = e.resaltado === 'ninguno' ? null : e.color_resaltado, fs = +(size * (med.winAsc + med.winDesc)).toFixed(1);
  const f = (sy = 0) => `\\an7${wi === 0 ? animMarca(size, 0.18, x, y + sy, 0) : `\\pos(${Math.round(x)},${Math.round(y + sy)})`}${fuenteMarca(fam)}\\fs${fs}\\fsp${(-0.01 * size).toFixed(2)}\\shad0`;
  const linea = (layer, sy, extra, body) => ev.push(`Dialogue: ${layer},${assTime(s)},${assTime(en)},S,,0,0,0,,{${f(sy)}${extra}}${body}`);
  if (k > 0) {
    linea(0, 0, `\\1c&H000000&\\3c&H000000&\\bord${(size * 0.09 * k).toFixed(1)}\\1a&H78&\\3a&H78&\\blur${(size * 0.2 * k).toFixed(1)}`, parts.join(' '));
    linea(0, size * 0.03, `\\1c&H000000&\\3c&H000000&\\bord${(size * 0.02 * k).toFixed(1)}\\1a&H50&\\3a&H50&\\blur${(size * 0.05 * k).toFixed(1)}`, parts.join(' '));
  }
  linea(1, 0, `\\bord0\\blur0`, parts.map((p, i) => `{\\1c${assColor(i === wi && hl ? hl : e.relleno)}}${p}`).join(`{\\1c${assColor(e.relleno)}} `));
}
/* ---------- Fase H: kit «Burbujas» en libass ----------
   Subtítulos y rótulos (gancho, mensaje, serie) con las medidas de las piezas de la app (src/model/marca-piezas.js): Nunito (700, 800 y 900 en .ttf estáticos),
   morado noche y cian. Zonas seguras del kit: nada importante en los 400 px de abajo ni en los 130 px de la derecha. */
const IA_ZONA = { abajo: 400, derecha: 130 };
const IA_SOMBRAS = [[0.04, 0.1, 0.9], [0, 0.35, 0.55]]; // sombraIA de src/model/defaults.js: [desplazamiento y, desenfoque, opacidad] en em
const iaMed = peso => medidasMarca(famPeso('Nunito', peso));
/** subtítulo del kit: Nunito Black blanco con contorno morado noche (.12 em), sombra morada suave y la palabra que suena en cian; sube .35 em en 0,18 s (la primera palabra del grupo) */
function iaSubtitulo(g, wi, s, en, e, ev) {
  const C = kitMarca(KIT_IA).colores, size = e.tamano, fam = FUENTE_ALIAS[e.fuente] || e.fuente, med = medidasMarca(fam), k = e.sombra / 5;
  const parts = g.map(x => assTextMarca(x.w)), cx = SW / 2, cy = Math.round(e.posicion * SH), fs = +(size * (med.winAsc + med.winDesc)).toFixed(1);
  const hl = e.resaltado === 'ninguno' ? null : e.color_resaltado, noche = C.moradoNoche;
  const f = (sy = 0) => `\\an5${wi === 0 ? animMarca(size, 0.18, cx, cy + sy, 0) : `\\pos(${cx},${cy + sy})`}${fuenteMarca(fam)}\\fs${fs}\\fsp0\\shad0`;
  const linea = (layer, sy, extra, body) => ev.push(`Dialogue: ${layer},${assTime(s)},${assTime(en)},S,,0,0,0,,{${f(sy)}${extra}}${body}`);
  if (k > 0) for (const [dy, bl, op] of IA_SOMBRAS) linea(0, size * dy, `\\1c${assColor(noche)}\\3c${assColor(noche)}\\bord${e.borde.toFixed(1)}\\1a${assAlpha(op)}\\3a${assAlpha(op)}\\blur${(size * bl * 0.5 * k).toFixed(1)}`, parts.join(' '));
  linea(1, 0, `\\bord${e.borde.toFixed(1)}\\3c${assColor(noche)}\\blur0`, parts.map((p, i) => `{\\1c${assColor(i === wi && hl ? hl : e.relleno)}}${p}`).join(`{\\1c${assColor(e.relleno)}} `));
}
/** rótulos del guion con el kit de la IA: gancho (caja morado noche, desde el fotograma 0), mensaje (bocadillo lila con «Copia esto»), serie («#01» en cian) y rótulo (como un subtítulo) */
function iaTexto(t, ev, dur) {
  const C = kitMarca(KIT_IA).colores, estilo = t.estilo, s = t.s, e = Math.min(dur, t.e), size = t.size, cx = t.x * SW, cy = t.y * SH;
  if (e - s < 0.05) return true;
  const xDe = w => (t.alinear === 'izquierda' ? cx : t.alinear === 'derecha' ? cx - w : cx - w / 2);
  const trozos = (linea, color, hlColor = C.cian) => linea.map((w, k) => ({ t: (k ? ' ' : '') + w.t, c: w.hl ? hlColor : color }));
  const mw = (peso, px) => x => anchoPieza(x, 'Nunito', peso, px), unir = l => l.map(w => w.t).join(' ');
  if (estilo === 'gancho') {
    const lh = 1.15, maxW = Math.min(SW - 2 * IA_ZONA.derecha, 820) - 1.1 * size, w9 = mw(900, size), lineas = balancearPieza(palabrasPieza(t.texto), maxW, w9), m = iaMed(900);
    const boxW = Math.max(...lineas.map(l => w9(unir(l)))) + 1.1 * size, boxH = lineas.length * lh * size + 0.6 * size, left = cx - boxW / 2, top = cy - boxH / 2;
    ev.push(evDib(1, s, e, C.moradoNoche, 1, '\\pos(0,0)\\fad(0,400)', dibRedondo(left, top, boxW, boxH, 0.35 * size)));
    lineas.forEach((l, i) => ev.push(evTexto(2, s, e, cx - w9(unir(l)) / 2, baseDePieza(top + 0.3 * size + i * lh * size, lh, 'Nunito', 900, size) - m.winAsc * size, size, 'Nunito Black', m, trozos(l, C.blanco), { anim: false, extra: '\\fad(0,400)', fsp: 0 })));
    return true;
  }
  if (estilo === 'mensaje') {
    const fl = 0.55 * size, padX = 0.85 * size, padY = 0.65 * size, gap = 0.3 * size, lh = 1.3, maxB = 820, w7 = mw(700, size), mB = iaMed(700), mX = iaMed(800);
    const etiqueta = String(t.texto2 || 'Copia esto').replace(/[{}\\]/g, ''), lineas = balancearPieza(palabrasPieza(t.texto), maxB - 2 * padX, w7), n = lineas.length;
    const textoW = Math.max(...lineas.map(l => w7(unir(l))), 1), labelW = anchoPieza(etiqueta, 'Nunito', 800, fl), W = Math.min(maxB, Math.max(textoW, labelW) + 2 * padX);
    const labelH = 1.1 * fl, H = padY * 2 + labelH + gap + n * lh * size, left = cx - W / 2, top = cy - H / 2, labelTop = top + padY, textTop = labelTop + labelH + gap;
    const mv = animMarca(size, 0.3, 0, 0, 0.4), s2 = s + Math.min(0.12, (e - s) / 2), opt = { em: size, salida: 0.4, fsp: 0 };
    ev.push(evDib(1, s, e, C.lila, 1, mv, dibRedondo(left, top, W, H, 0.6 * size)));
    ev.push(evDib(1, s, e, C.lila, 1, mv, dibPoli([[left, top + H - 0.6 * size], [left + 0.75 * size, top + H - 0.6 * size], [left, top + H + 0.45 * size]]))); // el piquito, abajo a la izquierda
    ev.push(evTexto(3, s2, e, left + padX, baseDePieza(labelTop, 1.1, 'Nunito', 800, fl) - mX.winAsc * fl, fl, 'Nunito ExtraBold', mX, [{ t: etiqueta, c: C.moradoVivo }], opt));
    lineas.forEach((l, i) => ev.push(evTexto(3, s2, e, left + padX, baseDePieza(textTop, lh, 'Nunito', 700, size) + i * lh * size - mB.winAsc * size, size, 'Nunito', mB, trozos(l, C.tinta), opt)));
    return true;
  }
  if (estilo === 'serie') {
    const txt = sinAsteriscos(t.texto), m = iaMed(800), w = anchoPieza(txt, 'Nunito', 800, size);
    ev.push(evTexto(1, s, e, xDe(w), baseDePieza(cy - 0.55 * size, 1.1, 'Nunito', 800, size) - m.winAsc * size, size, 'Nunito ExtraBold', m, [{ t: txt, c: C.cian }], { salida: 0.4, fsp: 0 }));
    return true;
  }
  // rótulo: como un subtítulo (Nunito Black blanco con contorno morado noche y sombra suave), sin entrada que cuente
  const lh = 1.08, w9 = mw(900, size), lineas = balancearPieza(palabrasPieza(t.texto), SW - 2 * IA_ZONA.derecha - 120, w9), m = iaMed(900), top = cy - lineas.length * lh * size / 2;
  lineas.forEach((l, i) => {
    const w = w9(unir(l)), x = xDe(w), y = baseDePieza(top + i * lh * size, lh, 'Nunito', 900, size) - m.winAsc * size, noche = trozos(l, C.moradoNoche, C.moradoNoche), opt = { fsp: 0, salida: 0.4 };
    for (const [dy, bl, op] of IA_SOMBRAS) ev.push(evTexto(0, s, e, x, y + size * dy, size, 'Nunito Black', m, noche, { ...opt, extra: `\\bord${(size * 0.12).toFixed(1)}\\3c${assColor(C.moradoNoche)}\\1a${assAlpha(op)}\\3a${assAlpha(op)}\\blur${(size * bl * 0.5).toFixed(1)}` }));
    ev.push(evTexto(1, s, e, x, y, size, 'Nunito Black', m, trozos(l, C.blanco), { ...opt, extra: `\\bord${(size * 0.12).toFixed(1)}\\3c${assColor(C.moradoNoche)}` }));
  });
  return true;
}
function buildAss(words, { font = 'Anton', color = '#FFD400', dur = Infinity, textos = [], prof = shortProfile(), estilo = null } = {}) {
  const e = estilo || parseSubEstilo(null, prof, { font, colorGuion: color }), mg = e.ia ? IA_ZONA.derecha : subMargin(e, prof); // IA: 130 px libres a cada lado (la zona segura de la derecha)
  const groups = wordGroups(words, e.ia ? 'ia' : e.marca ? 'palabra' : 'clasico'), ev = [], K = e.marca && !e.ia ? kitMarca() : null;
  // textos rehechos: aparecen con un pequeño zoom y se funden al irse. Centrados por defecto (an8 sobre x = 0,5 del ancho completo)
  textos.forEach(t => {
    if (e.ia && iaTexto(t, ev, dur)) return; // Fase H: gancho, mensaje, serie o rótulo con el kit Burbujas
    if (K && marcaTexto(t, K, ev, dur)) return; // Fase G: título de arriba, lugar o rótulo con la marca
    const txt = t.texto.replace(/[{}\\]/g, '').replace(/\r?\n/g, '\\N'), alinear = t.alinear || (t.izq ? 'izquierda' : 'centro'), an = alinear === 'izquierda' ? 7 : alinear === 'derecha' ? 9 : 8;
    const caja = t.caja !== undefined ? t.caja : t.estilo === 'caja' ? t.color : null, fill = t.fill || (t.estilo === 'caja' ? '#FFFFFF' : t.color) || '#FFFFFF';
    const col = `\\c${assColor(fill)}${caja ? `\\3c${assColor(caja)}` : ''}${t.borde != null ? `\\bord${t.borde}` : ''}`;
    ev.push(`Dialogue: 1,${assTime(t.s)},${assTime(Math.min(dur, t.e))},${caja ? 'C' : 'T'},,0,0,0,,{\\an${an}\\pos(${Math.round(t.x * SW)},${Math.round(t.y * SH)})\\fs${t.size}${col}\\fad(120,150)\\fscx88\\fscy88\\t(0,160,\\fscx100\\fscy100)}${txt}`);
  });
  const hl = assColor(e.color_resaltado), pos = `\\an5\\pos(${SW / 2},${Math.round(e.posicion * SH)})`;
  groups.forEach((g, gi) => {
    const next = groups[gi + 1], end = Math.min(dur, next && next[0].s - g[g.length - 1].e < 0.3 ? next[0].s : g[g.length - 1].e + 0.1); // en una pausa de verdad no hay subtítulo
    g.forEach((w, wi) => {
      const s = wi ? w.s : g[0].s, en = wi < g.length - 1 ? g[wi + 1].s : end;
      if (en - s < 0.01) return;
      if (e.suave) { marcaSubtitulo(g, wi, s, en, e, K, ev); return; } // Fase G: blanco, sombra difusa, palabra que suena en cian y entrada que sube
      if (e.ia && !e.caja && e.resaltado !== 'caja') { iaSubtitulo(g, wi, s, en, e, ev); return; } // Fase H: Nunito Black con contorno morado noche
      // la palabra que suena se marca y se deshace a mano (con \\r volvería la alineación del estilo y se perdería el centrado)
      const mark = e.resaltado === 'ninguno' ? null : e.resaltado === 'caja' ? `\\3c${hl}${e.caja ? '' : '\\bord14'}` : `\\c${hl}`;
      const unmark = e.resaltado === 'caja' ? `\\3c${e.caja ? assColor(e.caja) : '&H00000000&'}${e.caja ? '' : `\\bord${e.borde}`}` : `\\c${assColor(e.relleno)}`;
      const txtDe = x => (e.marca ? assTextMarca(x.w) : assText(x.w)), fn = e.marca ? fuenteMarca(e.fuente) : '';
      const text = g.map((x, xi) => (xi === wi && mark ? `{${mark}\\fscx112\\fscy112\\t(0,90,\\fscx100\\fscy100)}${txtDe(x)}{${unmark}}` : txtDe(x))).join(' ');
      ev.push(`Dialogue: 0,${assTime(s)},${assTime(en)},S,,0,0,0,,{${pos}${fn}}${text}`);
    });
  });
  const A = assColor, black = '&H00000000&';
  const sub = e.caja
    ? `Style: S,${e.fuente},${e.tamano},${A(e.relleno)},${A(e.relleno)},${A(e.caja)},&H4D000000&,0,0,0,0,100,100,1,0,3,${e.borde > 0 ? e.borde : 14},${e.sombra},2,${mg},${mg},${SH - prof.subBottom},1\n`
    : `Style: S,${e.fuente},${e.tamano},${A(e.relleno)},${A(e.relleno)},${black},&H4D000000&,0,0,0,0,100,100,1,0,1,${e.borde},${e.sombra},2,${mg},${mg},${SH - prof.subBottom},1\n`;
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${SW}\nPlayResY: ${SH}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\n` +
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n' +
    sub +
    `Style: T,${font},84,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H99000000&,0,0,0,0,100,100,1,0,1,7,3,8,0,0,0,1\n` +
    `Style: C,${font},84,&H00FFFFFF&,&H00FFFFFF&,&H001721E6&,&H00000000&,0,0,0,0,100,100,1,0,3,16,0,8,0,0,0,1\n\n` +
    `[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${ev.join('\n')}\n`;
}

/* ---------- encuadre de un tramo: de [entrada] a [salida] en 1080×1920 ---------- */
/* recorte de proporción ow:oh dentro de la región [rx, ry, rw, rh] (px), centrado en fx, fy (0–1 de la región) */
function cropIn(ow, oh, [rx, ry, rw, rh], fx, fy, zoom, ruta = null) {
  let cw, ch; if (rw / rh > ow / oh) { ch = rh / zoom; cw = ch * ow / oh; } else { cw = rw / zoom; ch = cw * oh / ow; }
  cw = Math.min(even(cw), rw - rw % 2); ch = Math.min(even(ch), rh - rh % 2);
  const px = f => Math.round(rx + clamp(f * rw - cw / 2, 0, rw - cw)), py = f => Math.round(ry + clamp(f * rh - ch / 2, 0, rh - ch));
  // con ruta (seguir: true) la esquina del recorte es una función de t (segundos desde el principio del tramo): lineal entre las claves de la ruta
  const pos = ruta && ruta.length > 1 ? `'${exprRuta(ruta.map(q => [q[0], px(q[1])]))}':'${exprRuta(ruta.map(q => [q[0], py(q[2])]))}'` : `${px(fx)}:${py(fy)}`;
  return `crop=${cw}:${ch}:${pos},scale=${ow}:${oh}:flags=lanczos,setsar=1`;
}
function frameGraph(tr, vid, inp, out, k) {
  const all = [0, 0, vid.w, vid.h];
  if (tr.tapar) {
    // cada rectángulo se desenfoca mucho (con un margen para que no se note el borde) y se pone encima
    const n = tr.tapar.length, parts = [`[${inp}]split=${n + 1}[tq${k}_0]${tr.tapar.map((z, j) => `[tz${k}_${j}]`).join('')}`];
    tr.tapar.forEach(([zx, zy, zw, zh], j) => {
      const x = even(clamp(zx * vid.w, 0, vid.w - 8)), y = even(clamp(zy * vid.h, 0, vid.h - 8)), w = even(clamp(zw * vid.w, 8, vid.w - x)), h = even(clamp(zh * vid.h, 8, vid.h - y));
      parts.push(`[tz${k}_${j}]crop=${w}:${h}:${x}:${y},gblur=sigma=${Math.max(6, Math.round(h / 3))}:steps=3[tb${k}_${j}]`, `[tq${k}_${j}][tb${k}_${j}]overlay=${x}:${y}[tq${k}_${j + 1}]`);
    });
    return parts.join(';') + ';' + frameGraph({ ...tr, tapar: null }, vid, `tq${k}_${n}`, out, k);
  }
  if (tr.modo === 'recorte') return `[${inp}]${cropIn(SW, SH, all, tr.x, tr.y, tr.zoom, tr.ruta)}[${out}]`;
  // apilado: la mitad izquierda arriba y la derecha abajo, cada una a lo ancho
  if (tr.modo === 'apilado') {
    const hw = Math.floor(vid.w / 2);
    return `[${inp}]split[l${k}][r${k}];[l${k}]${cropIn(SW, SH / 2, [0, 0, hw, vid.h], 0.5, tr.y, tr.zoom)}[lt${k}];` +
      `[r${k}]${cropIn(SW, SH / 2, [vid.w - hw, 0, hw, vid.h], 0.5, tr.y, tr.zoom)}[rb${k}];[lt${k}][rb${k}]vstack[${out}]`;
  }
  // partido: arriba una franja con la zona (texto o gráfico) y debajo el recorte de la persona, sin desenfoque
  if (tr.modo === 'partido') {
    const [zx, zy, zw, zh] = tr.zona, cw = even(zw * vid.w), ch = even(zh * vid.h), cx = Math.round(clamp(zx * vid.w, 0, vid.w - cw)), cy = Math.round(clamp(zy * vid.h, 0, vid.h - ch));
    let fw = SW, fh = SW * ch / cw; const FG_TOP = tr.prof.fgTop, maxH = SH * 0.55 - FG_TOP;
    if (fh > maxH) { fh = maxH; fw = maxH * cw / ch; }
    fw = even(fw);
    // el 10 % de arriba (lo tapa la interfaz) se llena con lo que hay encima de la zona en el plano, o en negro
    const sc = fw / cw, ex = even(Math.min(cy, FG_TOP / sc)), h1 = even((ch + ex) * sc), topH = Math.max(h1, even(FG_TOP + fh));
    return `[${inp}]split[pa${k}][pb${k}];[pa${k}]crop=${cw}:${ch + ex}:${cx}:${cy - ex},scale=${fw}:${h1}:flags=lanczos,setsar=1,pad=${SW}:${topH}:${(SW - fw) / 2}:${topH - h1}:color=black[pt${k}];` +
      `[pb${k}]${cropIn(SW, SH - topH, all, tr.x, tr.y, tr.zoom, tr.ruta)}[pd${k}];[pt${k}][pd${k}]vstack[${out}]`;
  }
  // entero / zona: el plano (o su zona) de lado a lado, encima de una copia ampliada, desenfocada y oscurecida
  const [zx, zy, zw, zh] = tr.modo === 'zona' ? tr.zona : [0, 0, 1, 1];
  const cw = even(zw * vid.w), ch = even(zh * vid.h), cx = Math.round(clamp(zx * vid.w, 0, vid.w - cw)), cy = Math.round(clamp(zy * vid.h, 0, vid.h - ch));
  let fw = SW, fh = SW * ch / cw; const FG_TOP = tr.prof.fgTop, FG_BOTTOM = tr.prof.fgBottom, maxH = FG_BOTTOM - FG_TOP;
  if (fh > maxH) { fh = maxH; fw = maxH * cw / ch; }
  fw = even(fw); fh = even(fh);
  const fy = Math.round(clamp((FG_TOP + FG_BOTTOM) / 2 - fh / 2, 0, SH - fh));
  return `[${inp}]split[bg${k}][fg${k}];` +
    `[bg${k}]scale=${SW / 4}:${SH / 4}:force_original_aspect_ratio=increase,crop=${SW / 4}:${SH / 4},gblur=sigma=9,eq=brightness=-0.13:saturation=1.15,scale=${SW}:${SH},setsar=1[bb${k}];` +
    `[fg${k}]crop=${cw}:${ch}:${cx}:${cy},scale=${fw}:${fh}:flags=lanczos,setsar=1[ff${k}];` +
    `[bb${k}][ff${k}]overlay=(W-w)/2:${fy}[${out}]`;
}
/* ---------- Fase H: short de pantalla dividida ----------
   1080×1920 con la cámara arriba (0–640 px, recortada para llenar 1080×640) y la grabación de pantalla del móvil abajo (640–1920 px: entera, sin recortar y centrada
   en 1080×1280), sobre un fondo liso (morado noche en el kit de la IA). Son las medidas de docs/marca/burbujas.json (formato.pantallaDividida) y las de
   src/model/pantalla-dividida.js. Los tramos se cortan sobre el tiempo de la cámara; el de la pantalla es el de la cámara + «desfase». */
const DIVIDIDA = { camH: 640, panY: 640, panH: 1280 };
/** el filtro de un tramo: entradas ya recortadas en el tiempo (`inCam`, `inPan`); `dur`: lo que dura el fondo liso; `fps`: fps de salida */
function divididaGraph(tr, cam, inCam, inPan, out, k, { fondo = kitMarca(KIT_IA).colores.moradoNoche, dur = tr.len, fps = '30' } = {}) {
  const all = [0, 0, cam.w, cam.h], c = `0x${String(fondo).replace('#', '').toUpperCase()}`;
  return `color=c=${c}:s=${SW}x${SH}:r=${fps}:d=${(+dur).toFixed(3)}[df${k}];` +
    `[${inCam}]${cropIn(SW, DIVIDIDA.camH, all, tr.x, tr.y, tr.zoom)}[dc${k}];` +
    `[${inPan}]scale=${SW}:${DIVIDIDA.panH}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,setsar=1[dp${k}];` +
    `[df${k}][dc${k}]overlay=0:0[dv${k}];[dv${k}][dp${k}]overlay=(W-w)/2:${DIVIDIDA.panY}+(${DIVIDIDA.panH}-h)/2:eof_action=repeat[${out}]`;
}

/* ---------- Fase H: sincronizar dos grabaciones por el sonido (src/services/sincronia.js, sin el navegador) ----------
   Envolvente de volumen a 100 valores por segundo y correlación cruzada normalizada (Pearson) dentro de ±30 s; solo se fía si pasa de 0,45 y gana al mejor
   desfase a más de medio segundo por 0,08. */
const SINC = { hz: 100, rango: 30, maxSeg: 90, rMin: 0.45, rGap: 0.08 };
/** correlación de Pearson entre `mov` y `ref` desplazada k valores (ref[j + k] frente a mov[j]) para cada k de kMin a kMax, solo sobre lo que se solapa. -> { k, r, r2, puntos } o null */
function correlarEnvolventes(ref, mov, kMin, kMax, hz = SINC.hz) {
  const nA = ref.length, nB = mov.length, minN = Math.min(nB, Math.max(2 * hz, Math.floor(nB * 0.4)));
  const sa = new Float64Array(nA + 1), sa2 = new Float64Array(nA + 1), sb = new Float64Array(nB + 1), sb2 = new Float64Array(nB + 1);
  for (let i = 0; i < nA; i++) { sa[i + 1] = sa[i] + ref[i]; sa2[i + 1] = sa2[i] + ref[i] * ref[i]; }
  for (let i = 0; i < nB; i++) { sb[i + 1] = sb[i] + mov[i]; sb2[i + 1] = sb2[i] + mov[i] * mov[i]; }
  const ks = [], rs = [];
  for (let k = kMin; k <= kMax; k++) {
    const j0 = Math.max(0, -k), j1 = Math.min(nB, nA - k), n = j1 - j0; if (n < minN) continue;
    let dot = 0; for (let j = j0; j < j1; j++) dot += ref[j + k] * mov[j];
    const mA = (sa[j1 + k] - sa[j0 + k]) / n, mB = (sb[j1] - sb[j0]) / n;
    const vA = sa2[j1 + k] - sa2[j0 + k] - n * mA * mA, vB = sb2[j1] - sb2[j0] - n * mB * mB;
    ks.push(k); rs.push(vA > 1e-12 && vB > 1e-12 ? (dot - n * mA * mB) / Math.sqrt(vA * vB) : 0);
  }
  if (!ks.length) return null;
  let b = 0; for (let i = 1; i < rs.length; i++) if (rs[i] > rs[b]) b = i;
  let r2 = -1; for (let i = 0; i < rs.length; i++) if (Math.abs(ks[i] - ks[b]) > 0.5 * hz && rs[i] > r2) r2 = rs[i];
  let k = ks[b]; // interpolación parabólica alrededor del máximo
  if (b > 0 && b < rs.length - 1 && ks[b - 1] === k - 1 && ks[b + 1] === k + 1) { const d = rs[b - 1] - 2 * rs[b] + rs[b + 1]; if (d < 0) k += 0.5 * (rs[b - 1] - rs[b + 1]) / d; }
  return { k, r: rs[b], r2, puntos: ks.length };
}
/** envolvente de volumen de una señal mono `muestras` (Float32Array) de `sr` Hz: raíz de la raíz de la media de cuadrados de cada 10 ms (el volumen que se oye) */
function envolventeDeMuestras(muestras, sr, hz = SINC.hz) {
  const n = Math.floor(muestras.length * hz / sr), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * sr / hz), b = Math.min(muestras.length, Math.max(a + 1, Math.floor((i + 1) * sr / hz)));
    let sum = 0; for (let j = a; j < b; j++) sum += muestras[j] * muestras[j];
    out[i] = Math.sqrt(Math.sqrt(sum / Math.max(1, b - a)));
  }
  return out;
}
/** la envolvente de los primeros `seg` segundos del sonido de un archivo (ffmpeg lo pasa a mono, 8 kHz, float): null si no tiene sonido */
async function envolventeDeArchivo(file, seg, hz = SINC.hz) {
  const sr = 8000, r = await run(findFfmpeg().ffmpeg, ['-hide_banner', '-v', 'error', '-t', String(seg), '-i', file, '-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-'], { timeout: 300000 });
  if (r.code !== 0 || r.stdout.length < sr * 4) return null;
  const b = r.stdout, m = new Float32Array(Math.floor(b.length / 4));
  for (let i = 0; i < m.length; i++) m[i] = b.readFloatLE(i * 4);
  return envolventeDeMuestras(m, sr, hz);
}
/** Qué desfase hay entre dos envolventes: el tiempo de la pantalla = el de la cámara + desfase (segundos, redondeado al fotograma `fps`).
 *  `cam` y `pan` empiezan en el segundo 0 de su grabación. -> { ok: true, desfase, r } o { ok: false, motivo, r } */
function desfaseDeEnvolventes(cam, pan, { fps = 30, rango = SINC.rango, hz = SINC.hz } = {}) {
  const nB = Math.min(pan.length, SINC.maxSeg * hz), mov = pan.subarray(0, nB), ref = cam.subarray(0, Math.min(cam.length, nB + rango * hz));
  if (mov.length < 2 * hz || ref.length < 2 * hz) return { ok: false, r: 0, motivo: 'Una de las dos grabaciones dura menos de 2 s de sonido: no hay con qué comparar.' };
  const c = correlarEnvolventes(ref, mov, -rango * hz, rango * hz, hz);
  if (!c || c.r < SINC.rMin || c.r - c.r2 < SINC.rGap) return { ok: false, r: c ? Math.max(0, c.r) : 0, motivo: `No encuentro una coincidencia clara entre los dos sonidos (${Math.round((c ? Math.max(0, c.r) : 0) * 100)} % de parecido).` };
  return { ok: true, r: c.r, desfase: Math.round(-(c.k / hz) * fps) / fps }; // c.k/hz = cámara − pantalla
}
async function sincronizarPorSonido(camaraFile, pantallaFile, fps = 30) {
  const [cam, pan] = await Promise.all([envolventeDeArchivo(camaraFile, SINC.maxSeg + SINC.rango), envolventeDeArchivo(pantallaFile, SINC.maxSeg)]);
  if (!cam || !pan) return { ok: false, r: 0, motivo: `${!cam ? 'La cámara' : 'La grabación de pantalla'} no tiene sonido.` };
  return desfaseDeEnvolventes(cam, pan, { fps });
}
/* instantes del short → tramo y segundo del vídeo */
const atShort = (G, t) => { const ap = (G.apoyos || []).find(a => t >= a.off && t < a.off + a.len); if (ap) return { tr: ap, src: ap.desde + clamp(t - ap.off, 0, ap.len - 0.05) }; const tr = G.tramos.find(x => t < x.off + x.len) || G.tramos[G.tramos.length - 1]; return { tr, src: tr.desde + clamp(t - tr.off, 0, tr.len - 0.05) }; };
/* .ass con los subtítulos y los textos rehechos; null si no hay nada que pintar */
function writeAss(G, work) {
  const words = G.frases ? shortWords(G.frases, G.tramos) : [];
  if (G.frases && !words.length) G.avisos.push('Ninguna frase de los subtítulos cae dentro de los tramos.');
  if (!words.length && !G.textos.length) return null;
  fs.writeFileSync(path.join(work.dir, 'short.ass'), buildAss(words, { font: work.font, color: G.color, dur: G.dur, textos: G.textos, prof: G.prof, estilo: G.subEstilo }), 'utf8');
  return { words: words.length, textos: G.textos.length };
}
const assSummary = (G, a) => `${a && a.words ? `Subtítulos: ${a.words} palabras (de ${G.fuente}).` : 'Sin subtítulos.'}${a && a.textos ? ` Textos rehechos: ${a.textos}.` : ''}`;
/* instantes del short que se revisan por defecto: el principio de cada tramo y la mitad de los largos */
/* revisión mínima de montar_short: el gancho y un solo instante más */
const fotogramasMinimos = G => [Math.min(0.6, G.dur / 2), G.apoyos.length ? G.apoyos[0].off + Math.min(0.5, G.apoyos[0].len / 2) : G.dur * 0.6].map(t => clamp(t, 0, G.dur - 0.05));
const defaultTimes = G => [...G.tramos.flatMap(t => [t.off + Math.min(0.6, t.len / 2), ...(t.len > 6 ? [t.off + t.len * 0.6] : [])]), ...(G.apoyos || []).map(a => a.off + Math.min(0.5, a.len / 2))].sort((a, b) => a - b).slice(0, 12);
const guionSummary = G => `${s1(G.dur)} s en ${G.tramos.length} tramo${G.tramos.length === 1 ? '' : 's'} (${G.tramos.map(t => `${G.vids.length > 1 ? path.basename(t.vid.file) + ' ' : ''}${t.modo} ${s1(t.desde)}–${s1(t.hasta)}`).join(' · ')})${G.apoyos.length ? ` y ${G.apoyos.length} plano${G.apoyos.length === 1 ? '' : 's'} de apoyo (${G.apoyos.map(a => `${path.basename(a.vid.file)} ${s1(a.desde)}–${s1(a.hasta)} en el ${s1(a.off)} s`).join(' · ')})` : ''}`;

async function previewShort(args) {
  const G = await loadGuion(args), work = workDir();
  try {
    const words = writeAss(G, work);
    let tiempos = Array.isArray(args.tiempos) && args.tiempos.length ? args.tiempos.slice(0, 12).map(Number).filter(Number.isFinite) : null;
    if (!tiempos) tiempos = defaultTimes(G);
    tiempos = tiempos.map(t => clamp(t, 0, G.dur - 0.05));
    const frames = tiempos.map(t => {
      const { tr: tr0, src } = atShort(G, t);
      const tr = tr0.ruta ? { ...tr0, ...posicionEn(tr0.ruta, src - tr0.desde), ruta: null } : tr0; // con «seguir», el recorte de ese instante
      if (tr.modo === 'dividida') { // Fase H: la cámara y, en el mismo instante, la grabación de pantalla (cámara + desfase)
        const D = G.dividida;
        return { file: tr.vid.file, t: src, file2: D.pantalla.file, t2: Math.max(0, src + D.desfase), label: `${s1(t)} s`,
          graph: (i, o, k, i2) => `${divididaGraph(tr, tr.vid, i, i2, `e${k}`, k, { fondo: G.fondo, dur: 1 })};[e${k}]trim=end_frame=1,setpts=PTS-STARTPTS+${t.toFixed(3)}/TB${words ? ',ass=short.ass:fontsdir=.' : ''},${zonesFilter(G.prof)}[${o}]` };
      }
      return { file: tr.vid.file, t: src, label: `${s1(t)} s`, graph: (i, o, k) => `${frameGraph(tr, tr.vid, i, `e${k}`, k)};[e${k}]setpts=PTS-STARTPTS+${t.toFixed(3)}/TB${words ? ',ass=short.ass:fontsdir=.' : ''},${zonesFilter(G.prof)}[${o}]` };
    });
    const lay = tiempos.length <= 4 ? { cols: tiempos.length, w: 396, h: 704 } : { cols: Math.ceil(tiempos.length / 2), w: 270, h: 480 };
    const image = await frameSheet(work, frames, lay);
    return { content: [{ type: 'image', data: image, mimeType: 'image/jpeg' }, { type: 'text', text: withWarnings(
      `Vista del short: ${guionSummary(G)}. Segundo del short en la esquina; en rojo, lo que tapa la interfaz de ${G.prof.nombre} (arriba ${Math.round(G.prof.arriba * 100)} %, abajo ${Math.round(G.prof.abajo * 100)} %, derecha ${Math.round(G.prof.derecha * 100)} % desde el ${Math.round(G.prof.derechaDesde * 100)} % del alto).\n` +
      `${assSummary(G, words)} Comprueba que ningún texto ni gráfico sale cortado, que nada importante queda en rojo y que los subtítulos se leen.${textoSujeto(G)}`, G.avisos) }] };
  } finally { work.done(); }
}

/* sonido igualado a −14 LUFS (YouTube) en dos pasadas */
async function measureLoudness(G, work, inputs, audioGraph) {
  const r = await run(findFfmpeg().ffmpeg, ['-hide_banner', '-nostats', ...inputs.flatMap(a => (a === '-i' ? ['-vn', '-i'] : [a])), '-filter_complex', `${audioGraph};[ac]loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json[an]`, '-map', '[an]', '-f', 'null', '-'], { cwd: work.dir, timeout: 600000 });
  const m = r.code === 0 && r.stderr.match(/\{[^{}]*"input_i"[^{}]*\}/);
  if (!m) return null;
  const j = JSON.parse(m[0]);
  return Number.isFinite(+j.input_i) && +j.input_i > -70 ? j : null;
}
/* ---------- O.6: voz limpia de viento y música de fondo con ducking ----------
   voz: "limpia" → paso alto a 80 Hz (el viento y los golpes de micro son graves) + arnndn (solo si hay un modelo .rnnn en herramientas/) + afftdn.
   musica: { archivo, volumen, fade } → la pista (de app/musica/) baja sola mientras habla el usuario (sidechaincompress) y se apaga con fundido al final.
   Todo va ANTES del loudnorm, así los −14 LUFS cuentan la mezcla final. */
const musicaDir = () => (process.env.BEAGU_MUSICA_DIR ? path.resolve(process.env.BEAGU_MUSICA_DIR) : ajustes().musica ? path.resolve(ajustes().musica) : path.join(appDir(), 'app', 'musica'));
function findRnnn() {
  const dirs = [];
  if (process.env.BEAGU_RNNN) dirs.push(process.env.BEAGU_RNNN);
  try { dirs.push(path.join(appDir(), 'app', 'herramientas')); } catch (e) { /* sin app: solo lo de al lado */ }
  dirs.push(path.join(__dirname, '..', '..', 'herramientas'));
  for (const d of dirs) {
    for (const dd of [d, path.join(d, 'rnnoise'), path.join(d, 'arnndn')]) {
      try {
        if (/\.rnnn$/i.test(dd) && fs.statSync(dd).isFile()) return dd;
        const f = fs.readdirSync(dd).find(n => /\.rnnn$/i.test(n)); if (f) return path.join(dd, f);
      } catch (e) { /* no existe */ }
    }
  }
  return null;
}
function parseVoz(v, avisos = []) {
  if (v === undefined || v === null || v === false || v === 'ninguna') return null;
  if (v === true || v === 'limpia') return 'limpia';
  avisos.push('«voz» solo admite "limpia": se ignora.');
  return null;
}
/* cadena de la voz: sin arnndn si no hay modelo (se omite sin fallar) */
const vozLimpiaFiltro = ({ rnnn = false } = {}) => ['highpass=f=80', ...(rnnn ? ['arnndn=m=voz.rnnn'] : []), 'afftdn=nr=12:nf=-30:tn=1'].join(',');
function pistasDeMusica(dir, sub = '', prof = 0) {
  let out = [];
  try {
    const base = path.join(dir, sub);
    for (const d of fs.readdirSync(base, { withFileTypes: true })) {
      const nombre = typeof d === 'string' ? d : d.name, rel = path.join(sub, nombre); // acepta Dirent o nombres sueltos
      let archivo, carpeta;
      if (typeof d === 'string') { try { const st = fs.statSync(path.join(base, nombre)); archivo = st.isFile(); carpeta = !archivo && st.isDirectory && st.isDirectory(); } catch (e) { archivo = carpeta = false; } }
      else { archivo = d.isFile(); carpeta = !archivo; }
      if (archivo && AUDIO_EXT.includes(path.extname(nombre).toLowerCase())) out.push(rel); else if (prof < 2 && carpeta) out = out.concat(pistasDeMusica(dir, rel, prof + 1));
    }
  } catch (e) { /* sin carpeta */ }
  return out;
}
function resolverMusica(archivo) {
  const nombre = String(archivo || '').trim().replace(/^["']|["']$/g, '');
  if (!nombre) throw new Error('«musica.archivo» está vacío: pon el nombre de una pista de app/musica/ o su ruta completa.');
  const dir = musicaDir(), cands = [];
  if (path.isAbsolute(nombre)) cands.push(nombre);
  else { const base = path.resolve(dir, nombre); if (base.startsWith(dir + path.sep)) { cands.push(base); AUDIO_EXT.forEach(e => cands.push(base + e)); } }
  for (const c of cands) { try { if (fs.statSync(c).isFile() && AUDIO_EXT.includes(path.extname(c).toLowerCase())) return c; } catch (e) { /* siguiente */ } }
  // también en subcarpetas (p. ej. app/musica/Epidemic, enlazada a la biblioteca del usuario) y por parte del nombre («Into the Forest»)
  const lista = pistasDeMusica(dir), q = nombre.toLowerCase();
  const hit = lista.find(p => path.basename(p).toLowerCase() === q) || lista.find(p => path.basename(p).toLowerCase().includes(q));
  if (hit) return path.join(dir, hit);
  throw new Error(`No encuentro la música «${nombre}» en ${dir}. ${lista.length ? 'Pistas que hay: ' + lista.slice(0, 20).map(p => path.basename(p)).join(', ') + '.' : 'La carpeta está vacía: {{autor}} tiene que dejar ahí pistas libres de derechos (LEEME.txt).'}`);
}
function parseMusica(m, dur, avisos = []) {
  if (m === undefined || m === null || m === false) return null;
  const o = typeof m === 'string' ? { archivo: m } : m;
  if (!o || typeof o !== 'object') { avisos.push('«musica» tiene que ser { archivo, volumen?, fade? }: se ignora.'); return null; }
  const file = resolverMusica(o.archivo);
  const volumen = o.volumen != null && Number.isFinite(+o.volumen) ? clamp(+o.volumen, 0.02, 1) : 0.25;
  const fade = o.fade != null && Number.isFinite(+o.fade) ? clamp(+o.fade, 0, 10) : 2;
  return { file, nombre: path.basename(file), volumen, fade: Math.min(fade, dur / 2) };
}
/* sentencias de filtro desde la etiqueta `entrada` (la voz) hasta `salida`; `musicIdx` = índice de la entrada de la música */
function cadenaAudio({ voz, musica, dur, entrada, salida, musicIdx, rnnn = false }) {
  if (!voz && !musica) return [`[${entrada}]anull[${salida}]`];
  const st = [];
  let vo = entrada;
  if (voz) { vo = musica ? 'vzc' : salida; st.push(`[${entrada}]${vozLimpiaFiltro({ rnnn })}[${vo}]`); }
  if (musica) {
    const f = +musica.fade.toFixed(2), d = +dur.toFixed(3);
    st.push(`[${musicIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=duration=${d},asetpts=PTS-STARTPTS,volume=${musica.volumen},afade=t=in:d=0.4` +
      `${f > 0 ? `,afade=t=out:st=${Math.max(0, +(d - f).toFixed(3))}:d=${f}` : ''}[mus]`);
    st.push(`[${vo}]asplit=2[vz][sc]`, '[mus][sc]sidechaincompress=threshold=0.04:ratio=9:attack=15:release=450:makeup=1[duck]', `[vz][duck]amix=inputs=2:duration=first:dropout_transition=0[${salida}]`);
  }
  return st;
}
const resumenAudio = (G, rnnn) => `${G.voz ? `Voz limpia (paso alto 80 Hz${rnnn ? ', arnndn' : ''}, afftdn${!rnnn ? '; sin modelo arnndn en herramientas/, omitido' : ''}). ` : ''}${G.musica ? `Música «${G.musica.nombre}» al ${Math.round(G.musica.volumen * 100)} %, baja sola cuando se habla y se apaga en ${String(G.musica.fade).replace('.', ',')} s. ` : ''}`;

/* ---------- O.4: fotogramas candidatos para la miniatura (sacar_fotogramas) ----------
   Puntuación: nitidez = varianza del laplaciano (un fotograma movido o desenfocado la tiene baja) y exposición (ni quemado ni oscuro).
   Se puntúa sobre una copia pequeña en grises; los elegidos se sacan después a resolución completa en PNG a app/medios/fotogramas/. */
const GRIS_W = 480, GRIS_H = 270;
function puntuarGris(px, w, h) {
  let n = 0, s = 0, s2 = 0, mean = 0, hi = 0, lo = 0;
  for (let i = 0; i < px.length; i++) { mean += px[i]; if (px[i] >= 250) hi++; else if (px[i] <= 5) lo++; }
  mean /= px.length || 1;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, l = 4 * px[i] - px[i - 1] - px[i + 1] - px[i - w] - px[i + w];
    s += l; s2 += l * l; n++;
  }
  const varianza = n ? s2 / n - (s / n) * (s / n) : 0, sobre = hi / (px.length || 1), sub = lo / (px.length || 1);
  const expo = clamp(1 - Math.abs(mean - 125) / 125, 0, 1) * (1 - Math.min(1, (sobre + sub) * 2.5));
  return { varianza: +varianza.toFixed(2), brillo: +mean.toFixed(1), sobre: +sobre.toFixed(4), sub: +sub.toFixed(4), expo: +expo.toFixed(3) };
}
const percentil = (vals, p) => { const a = [...vals].sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : 0; };
/* cands: [{ t, varianza, expo, grupo? }]. Descarta los movidos (nitidez < 40 % de la de los nítidos del vídeo) y los mal expuestos;
   elige los n mejores separados al menos `sep` segundos. Con `grupo` (tiempos pedidos) elige el mejor de cada grupo. */
function elegirFotogramas(cands, n, { sep = 0 } = {}) {
  const ref = Math.max(percentil(cands.map(c => c.varianza), 0.75), 1e-6);
  const puntos = c => +(Math.min(c.varianza / ref, 1.5) * (0.4 + 0.6 * c.expo) * (c.bonus !== undefined ? c.bonus : 1)).toFixed(4); // bonus: cara visible (P.11)
  const todos = cands.map(c => ({ ...c, puntos: puntos(c), movido: c.varianza < 0.4 * ref, mala: c.expo < 0.15 }));
  const buenos = c => !c.movido && !c.mala;
  const elegidos = [];
  if (cands.some(c => c.grupo !== undefined)) {
    const grupos = [...new Set(cands.map(c => c.grupo))];
    for (const g of grupos) { const m = todos.filter(c => c.grupo === g).sort((a, b) => (buenos(b) - buenos(a)) || b.puntos - a.puntos)[0]; if (m) elegidos.push(m); }
  } else {
    const orden = [...todos].sort((a, b) => b.puntos - a.puntos);
    for (const c of orden.filter(buenos)) if (elegidos.length < n && elegidos.every(e => Math.abs(e.t - c.t) >= sep)) elegidos.push(c);
    for (const c of orden.filter(x => !elegidos.includes(x) && buenos(x))) if (elegidos.length < n) elegidos.push(c); // si no caben con la separación, se rellenan igual
  }
  elegidos.sort((a, b) => a.t - b.t);
  return { elegidos, descartados: todos.filter(c => !elegidos.includes(c) && (c.movido || c.mala)).length, total: todos.length };
}
/* instantes a puntuar: tiempos pedidos (con un pequeño entorno de ±0,2 s) o 3·n repartidos por el vídeo */
function candidatosFotogramas({ dur, n, tiempos }) {
  const lim = t => clamp(+t, 0, Math.max(0, dur - 0.1));
  if (Array.isArray(tiempos) && tiempos.length) return tiempos.slice(0, 24).map(Number).filter(Number.isFinite).flatMap((t, g) => [-0.2, 0, 0.2].map(d => ({ t: +lim(t + d).toFixed(2), grupo: g })));
  const k = clamp(Math.round(n), 1, 24), m = Math.min(60, k * 3), a = dur * 0.03, b = dur * 0.97;
  return Array.from({ length: m }, (_, i) => ({ t: +(m === 1 ? dur / 2 : a + (b - a) * i / (m - 1)).toFixed(2) }));
}
/* la misma cadena que usa servidor/ffmpeg.cjs al convertir: HLG/PQ (HDR) a SDR bt709 sin colores lavados (necesita zscale; si falta, se saca sin ella) */
const TONEMAP_HDR = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=pc,format=rgb24';
const FOTO_RE =/^medios\/fotogramas\/[A-Za-z0-9_][\w.\- ()]{0,120}\.(png|jpe?g)$/i;
async function grisEn(file, t) {
  const r = await run(findFfmpeg().ffmpeg, ['-hide_banner', '-v', 'error', '-ss', t.toFixed(3), '-i', file, '-frames:v', '1', '-an', '-sn', '-vf', `scale=${GRIS_W}:${GRIS_H}`, '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { timeout: 60000 });
  return r.code === 0 && r.stdout.length === GRIS_W * GRIS_H ? r.stdout : null;
}
/* P.11: fotogramas por momento. Los instantes salen de la transcripción (llegada, cima, esfuerzo o una frase); de cada uno se elige el fotograma más nítido CON CARA
   (el mismo detector YuNet del sujeto, sujeto.py). Sin detector, solo nitidez y exposición. */
async function carasEnTiempos(file, tiempos) {
  const det = detectorSujeto(); if (!det) return null;
  const work = workDir();
  try {
    fs.mkdirSync(path.join(work.dir, 'fr'));
    for (let i = 0; i < tiempos.length; i += 4) await Promise.all(tiempos.slice(i, i + 4).map((t, j) => run(findFfmpeg().ffmpeg, ['-hide_banner', '-v', 'error', '-y', '-ss', t.toFixed(3), '-i', file, '-frames:v', '1', '-an', '-sn', '-vf', `scale=${SUJ.ancho}:-2`, '-q:v', '3', path.join(work.dir, 'fr', `f_${String(i + j + 1).padStart(5, '0')}.jpg`)], { timeout: 60000 })));
    const p = await run(det.py.exe, [...det.py.pre, det.script, path.join(work.dir, 'fr'), det.modelo], { timeout: 600000 });
    if (p.code !== 0) throw new Error('El detector de caras ha fallado: ' + p.stderr.trim().split('\n').pop());
    const fr = JSON.parse(p.stdout.toString('utf8')).frames;
    return tiempos.map((_, i) => fr[i] || []);
  } finally { work.done(); }
}
/** los instantes a puntuar para «momento»/«cue»: hasta n+2 momentos de la transcripción, cada uno con sus instantes (grupo) */
function candidatosPorMomento(file, args, dur, n) {
  const MOM = servidorMod('momentos.cjs'), tx = transcripcionBuena(file), frases = tx.cargadas.flatMap(e => e.r.frases || []).filter(f => !f.dudoso);
  const cue = args.cue !== undefined ? args.cue : null, ms = MOM.buscarMomentos(frases, { momento: args.momento || '', cue, desde: Number.isFinite(+args.desde) ? +args.desde : -Infinity, hasta: Number.isFinite(+args.hasta) ? +args.hasta : Infinity, max: n + 2 });
  if (!ms.length) throw new Error(`No encuentro ningún momento ${args.momento ? '«' + args.momento + '»' : ''}${cue ? ' con «' + [].concat(cue).join('» / «') + '»' : ''} en la transcripción de «${path.basename(file)}». Prueba otro «momento», un «cue» con palabras que digas, o «tiempos».`);
  const cands = [];
  ms.forEach((m, g) => { for (const t of MOM.tiemposDe(m, { dur })) cands.push({ t, grupo: g, momento: g }); });
  return { cands, momentos: ms };
}
async function sacarFotogramas(args) {
  const file = videoPath(args.ruta), info = await probeVideo(file), FFM = findFfmpeg();
  const n = args.n !== undefined ? Number(args.n) : 6;
  const porMomento = !!(args.momento || (args.cue !== undefined && args.cue !== null && args.cue !== ''));
  if (!porMomento && !(Array.isArray(args.tiempos) && args.tiempos.length) && !(Number.isFinite(n) && n >= 1)) throw new Error('Pasa «n» (cuántos fotogramas, 1–24), «tiempos» (segundos del vídeo) o «momento» ("llegada", "cima", "esfuerzo") / «cue» (lo que dices).');
  const mom = porMomento ? candidatosPorMomento(file, args, info.dur, clamp(Math.round(args.n !== undefined && Number.isFinite(n) ? n : 3) || 3, 1, 12)) : null, avisosF = [];
  const cands = mom ? mom.cands : candidatosFotogramas({ dur: info.dur, n, tiempos: args.tiempos }), puntuados = [];
  for (let i = 0; i < cands.length; i += 4) {
    const lote = await Promise.all(cands.slice(i, i + 4).map(async c => { const px = await grisEn(file, c.t); return px ? { ...c, ...puntuarGris(px, GRIS_W, GRIS_H) } : null; }));
    puntuados.push(...lote.filter(Boolean));
  }
  if (!puntuados.length) throw new Error('No he podido leer fotogramas de ese vídeo.');
  if (mom && args.caras !== false) { // caras: los fotogramas con la cara visible y grande puntúan más
    try {
      const cajas = await carasEnTiempos(file, puntuados.map(c => c.t));
      if (cajas) puntuados.forEach((c, i) => Object.assign(c, servidorMod('momentos.cjs').bonusCara(cajas[i]), { caraTxt: servidorMod('momentos.cjs').bonusCara(cajas[i]).texto }));
      else avisosF.push(AVISO_SIN_DETECTOR + ' Se elige solo por nitidez y exposición.');
    } catch (e) { avisosF.push('Caras: ' + e.message); }
  }
  const k = mom ? mom.momentos.length : Array.isArray(args.tiempos) && args.tiempos.length ? Math.min(24, args.tiempos.length) : clamp(Math.round(n), 1, 24);
  let { elegidos, descartados, total } = elegirFotogramas(puntuados, k, { sep: info.dur / (2 * k) });
  if (mom) { // el mejor de cada momento, y de ellos los n con más puntos (momento pesa por lo claro que es)
    const nPide = clamp(Math.round(args.n !== undefined && Number.isFinite(n) ? n : 3) || 3, 1, 12);
    elegidos = elegidos.map(e => ({ ...e, momentoTxt: mom.momentos[e.momento] })).sort((a, b) => b.puntos * (1 + b.momentoTxt.puntos / 10) - a.puntos * (1 + a.momentoTxt.puntos / 10)).slice(0, nPide).sort((a, b) => a.t - b.t);
  }
  if (!elegidos.length) throw new Error(`Los ${total} fotogramas puntuados salen movidos o mal expuestos. Prueba otros tiempos o un tramo más tranquilo.`);
  const dir = path.join(appDir(), 'app', 'medios', 'fotogramas'); fs.mkdirSync(dir, { recursive: true });
  const base = libId(path.basename(file, path.extname(file))) || 'video', out = [];
  for (const e of elegidos) {
    const rel = `medios/fotogramas/${base}_${e.t.toFixed(1).replace('.', '-')}s.png`, abs = path.join(appDir(), 'app', rel);
    const escala = "scale='min(1920,iw)':-2:flags=lanczos";
    let r = info.hdr ? await run(FFM.ffmpeg, ['-hide_banner', '-v', 'error', '-y', '-ss', e.t.toFixed(3), '-i', file, '-frames:v', '1', '-an', '-sn', '-vf', `${escala},${TONEMAP_HDR}`, abs], { timeout: 120000 }) : null; // HDR del móvil (HLG): a SDR, o el PNG sale pálido
    if (!r || r.code !== 0) r = await run(FFM.ffmpeg, ['-hide_banner', '-v', 'error', '-y', '-ss', e.t.toFixed(3), '-i', file, '-frames:v', '1', '-an', '-sn', '-vf', escala, abs], { timeout: 120000 });
    if (r.code !== 0) throw ffFail('Sacar el fotograma', r);
    out.push({ ...e, rel, abs });
  }
  const dcF = destinoCanal(args, 'fuente', { silencio: true }); let notaF = ''; // O.11: copia a 05 Miniaturas\Fuentes (los PNG siguen en medios/fotogramas para crear_miniatura)
  if (dcF.dir) { const fd = path.join(dcF.dir, 'Fuentes'); fs.mkdirSync(fd, { recursive: true }); for (const e of out) fs.copyFileSync(e.abs, canalLib().libre(fd, path.basename(e.abs, '.png'), 'png').file); notaF = `Copiados también a ${fd} (${dcF.video ? dcF.video.nombre : 'canal'}).\n`; }
  const work = workDir();
  try {
    const image = await frameSheet(work, out.map((e, i) => ({ file, t: e.t, label: `${i + 1}   ${s1(e.t)} s` })), sheetLayout(out.length));
    const lineas = out.map((e, i) => `${i + 1}. ${s1(e.t)} s · nitidez ${Math.round(e.varianza)} · exposición ${Math.round(e.expo * 100)} %${e.caraTxt ? ' · ' + e.caraTxt : ''}${e.momentoTxt ? ` · ${e.momentoTxt.motivo} «${e.momentoTxt.texto.length > 60 ? e.momentoTxt.texto.slice(0, 57) + '…' : e.momentoTxt.texto}» (${s1(e.momentoTxt.desde)} s)` : ''} · ${e.rel}`);
    return { content: [{ type: 'image', data: image, mimeType: 'image/jpeg' }, { type: 'text', text:
      `${out.length} fotograma${out.length === 1 ? '' : 's'} de ${total} puntuados (descartados ${descartados} movidos o mal expuestos), guardados como PNG en ${dir}:\n${lineas.join('\n')}\n` + (avisosF.length ? avisosF.join('\n') + '\n' : '') + notaF +
      'Elige el mejor mirando la hoja (cara abierta, ojos abiertos, sin gesto raro) y ponlo en una miniatura: crear_miniatura con una capa {"type":"image","src":"medios/fotogramas/…png","w":…,"h":…} (y "quitarFondo":true para recortar a la persona al abrirla en la app).' }] };
  } finally { work.done(); }
}
/* miniaturas: una capa image con «src» de medios/fotogramas/ pasa a «foto» (la app la carga al abrir la miniatura y, con quitarFondo, recorta el fondo) */
function prepararFotos(layers, errs) {
  return layers.map((L, i) => {
    if (!L || typeof L !== 'object' || L.type !== 'image') return L;
    if (L.quitarFondo !== undefined && L.src === undefined) { errs.push(`Capa ${i}: «quitarFondo» solo vale en una capa image con «src» de medios/fotogramas/.`); return L; }
    if (L.src === undefined) return L;
    const src = String(L.src).replace(/\\/g, '/');
    if (!FOTO_RE.test(src) || src.includes('..')) { errs.push(`Capa ${i}: el «src» de una imagen en una miniatura tiene que ser un fotograma de sacar_fotogramas ("medios/fotogramas/archivo.png"); las demás fotos las pone {{autor}} en los huecos.`); return L; }
    try { const f = mediaDiskPath(src); if (!f || !fs.existsSync(f)) errs.push(`Capa ${i}: no existe «${src}» en app/medios/fotogramas (hazlo antes con sacar_fotogramas).`); } catch (e) { errs.push(`Capa ${i}: ${e.message}`); }
    const { src: _s, quitarFondo, ...resto } = L;
    return { ...resto, foto: src, ...(quitarFondo === true ? { quitarFondo: true } : {}) };
  });
}
async function buildShort(args) {
  const G = await loadGuion(args), FFM = findFfmpeg(), work = workDir(), t0 = Date.now();
  if (G.tramos.some(t => t.trans)) G.avisos.push('«transicion» solo se ve en crear_short_proyecto (la pinta la app): aquí los tramos van a corte seco.');
  if (!G.pub || !String(G.pub.titulo || '').trim()) G.avisos.push('Falta «publicacion.titulo»: el .txt sale sin título.');
  try {
    const words = writeAss(G, work), inputs = [], vg = [], ag = [], panIn = [], nT = G.tramos.length;
    G.tramos.forEach((t, k) => {
      inputs.push('-ss', t.desde.toFixed(3), '-t', t.len.toFixed(3), '-i', t.vid.file);
      if (G.dividida) { // Fase H: la grabación de pantalla (entradas tras la música) en el mismo instante: el tiempo de la cámara + desfase; el sonido es el de la cámara
        const pk = nT + (G.musica ? 1 : 0) + k;
        panIn.push('-ss', Math.max(0, t.desde + G.dividida.desfase).toFixed(3), '-t', t.len.toFixed(3), '-i', G.dividida.pantalla.file);
        vg.push(`[${k}:v]trim=duration=${t.len.toFixed(3)},setpts=PTS-STARTPTS,fps=${G.vid.fpsOut}[s${k}]`, `[${pk}:v]trim=duration=${t.len.toFixed(3)},setpts=PTS-STARTPTS,fps=${G.vid.fpsOut}[q${k}]`, divididaGraph(t, t.vid, `s${k}`, `q${k}`, `v${k}`, k, { fondo: G.fondo, fps: G.vid.fpsOut }));
      } else vg.push(`[${k}:v]trim=duration=${t.len.toFixed(3)},setpts=PTS-STARTPTS,fps=${G.vid.fpsOut}[s${k}]`, frameGraph(t, t.vid, `s${k}`, `v${k}`, k));
      const fade = Math.min(0.012, t.len / 4);
      ag.push(t.vid.audio
        ? `[${k}:a]atrim=duration=${t.len.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,afade=t=in:d=${fade},afade=t=out:st=${(t.len - fade).toFixed(3)}:d=${fade}[a${k}]`
        : `anullsrc=r=48000:cl=stereo,atrim=duration=${t.len.toFixed(3)}[a${k}]`);
    });
    const N = G.tramos.length, rnnn = G.voz ? findRnnn() : null, musicIdx = N;
    if (rnnn) fs.copyFileSync(rnnn, path.join(work.dir, 'voz.rnnn'));
    if (G.musica) inputs.push('-stream_loop', '-1', '-i', G.musica.file);
    // F-8: planos de apoyo = más entradas (tras la música), que se pegan sobre el vídeo ya unido; el sonido es el de los tramos
    const apIn = [], apG = [], apOv = [], conSonido = G.tramos.some(t => t.vid.audio);
    G.apoyos.forEach((a, j) => {
      apIn.push('-ss', a.desde.toFixed(3), '-t', a.len.toFixed(3), '-i', a.vid.file);
      apG.push(`[${N + (G.musica ? 1 : 0) + j}:v]trim=duration=${a.len.toFixed(3)},setpts=PTS-STARTPTS,fps=${G.vid.fpsOut}[as${j}]`, frameGraph(a, a.vid, `as${j}`, `av${j}`, `a${j}`), `[av${j}]setpts=PTS+${a.off.toFixed(3)}/TB[ap${j}]`);
      apOv.push(`[${j ? `vc${j}` : 'vc0'}][ap${j}]overlay=eof_action=pass:enable='between(t,${a.off.toFixed(3)},${(a.off + a.len).toFixed(3)})'[${j === G.apoyos.length - 1 ? 'vc' : `vc${j + 1}`}]`);
    });
    const post = (de, a) => cadenaAudio({ voz: G.voz, musica: G.musica, dur: G.dur, entrada: de, salida: a, musicIdx, rnnn: !!rnnn }).join(';');
    const audioGraph = `${ag.join(';')};${G.tramos.map((t, k) => `[a${k}]`).join('')}concat=n=${N}:v=0:a=1[ac0];${post('ac0', 'ac')}`;
    const loud = conSonido ? await measureLoudness(G, work, inputs, audioGraph) : null;
    const norm = loud ? `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${loud.input_i}:measured_TP=${loud.input_tp}:measured_LRA=${loud.input_lra}:measured_thresh=${loud.input_thresh}:offset=${loud.target_offset}:linear=true,aresample=48000` : 'anull';
    const graph = [...vg, ...ag, ...apG, `${G.tramos.map((t, k) => `[v${k}][a${k}]`).join('')}concat=n=${N}:v=1:a=1[${G.apoyos.length ? 'vc0' : 'vc'}][acc]`, ...apOv,
      `[vc]${words ? 'ass=short.ass:fontsdir=.,' : ''}format=yuv420p[vo]`, post('acc', 'acp'), `[acp]${norm}[ao]`].join(';\n');
    fs.writeFileSync(path.join(work.dir, 'short.txt'), graph, 'utf8');
    const fpsN = Math.round(G.vid.fps) || 30;
    const enc = nv => (nv ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '20', '-b:v', '0', '-maxrate', '25M', '-bufsize', '40M', '-profile:v', 'high']
      : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high']);
    const encode = nv => run(FFM.ffmpeg, ['-hide_banner', '-nostats', '-y', ...inputs, ...apIn, ...panIn, '-/filter_complex', 'short.txt', '-map', '[vo]', '-map', '[ao]', ...enc(nv), '-g', String(fpsN * 2), '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', 'short.mp4'], { cwd: work.dir });
    let nvenc = true, r = await encode(true);
    if (r.code !== 0) { nvenc = false; r = await encode(false); }
    if (r.code !== 0) throw ffFail('Montar el short', r);
    // a Vídeos\Shorts\AAAA-MM-DD_nombre.mp4, sin pisar uno que ya exista
    const dc = destinoCanal(args, 'short', { env: 'BEAGU_SHORTS_DIR' }), dir = dc.dir || shortsDir(); fs.mkdirSync(dir, { recursive: true }); // O.11: Canal\«AAAA-MM Tema»\04 Shorts o Canal\Shorts
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let base = `${day}_${G.nombre}`;
    if (dc.dir) { const C = canalLib(); base = C.libre(dir, C.nombreArchivo({ fecha: dc.video ? dc.video.mes : undefined, tema: dc.video ? C.temaDe(dc.video) : G.nombre, tipo: 'short', detalle: dc.video ? G.nombre : '' }), 'mp4', ['txt']).base; }
    else for (let n = 2; fs.existsSync(path.join(dir, base + '.mp4')) || fs.existsSync(path.join(dir, base + '.txt')); n++) base = `${day}_${G.nombre}_${n}`;
    if (dc.nota) G.avisos.push(dc.nota);
    const mp4 = path.join(dir, base + '.mp4'), txt = path.join(dir, base + '.txt');
    fs.copyFileSync(path.join(work.dir, 'short.mp4'), mp4);
    const p = G.pub || {}, tags = (Array.isArray(p.hashtags) ? p.hashtags : String(p.hashtags || '').split(/[\s,]+/)).filter(Boolean).map(h => '#' + String(h).replace(/^#+/, ''));
    if (String(p.titulo || '').length > 100) G.avisos.push(`El título tiene ${String(p.titulo).length} caracteres: YouTube admite 100.`);
    fs.writeFileSync(txt, `TÍTULO\n${p.titulo || ''}\n\nDESCRIPCIÓN\n${p.descripcion || ''}\n\nHASHTAGS\n${tags.join(' ')}\n`, 'utf8');
    // fotogramas del MP4 final para revisarlo
    const outVid = { file: mp4 }, checks = args.revision === 'minima' ? fotogramasMinimos(G) : defaultTimes(G).slice(0, 8); // revisión mínima: 2 fotogramas (el gancho y un instante medio o el primer apoyo)
    const image = await frameSheet(work, checks.map(t => ({ file: outVid.file, t, label: `${s1(t)} s`, graph: (i, o) => `[${i}]${zonesFilter(G.prof)}[${o}]` })),
      checks.length <= 4 ? { cols: checks.length, w: 396, h: 704 } : { cols: Math.ceil(checks.length / 2), w: 270, h: 480 });
    const mb = fs.statSync(mp4).size / 1048576;
    return { content: [{ type: 'image', data: image, mimeType: 'image/jpeg' }, { type: 'text', text: withWarnings(
      `Short hecho en ${Math.round((Date.now() - t0) / 1000)} s: ${mp4}\n${guionSummary(G)}. 1080×1920, ${Math.round(G.vid.fps * 100) / 100} fps, H.264 (${nvenc ? 'NVENC' : 'libx264'}), ${mb.toFixed(1).replace('.', ',')} MB.\n` +
      `Sonido: ${!conSonido ? 'el vídeo no tiene, va en silencio' : loud ? `AAC igualado a −14 LUFS (estaba a ${String(loud.input_i).replace('.', ',')} LUFS)` : 'AAC (sin igualar: no se pudo medir el volumen)'}. ${resumenAudio(G, !!rnnn)}` +
      `${assSummary(G, words)}\nPublicación: ${txt}\n` +
      'La imagen son fotogramas del MP4 final (en rojo, lo que tapa la interfaz de Shorts): revísalos y avisa a {{autor}} de lo que haya que retocar.' + textoSujeto(G), G.avisos) }] };
  } finally { work.done(); }
}

/* carpeta de la galería para crear_short_proyecto: la pedida («carpeta» fuera o dentro del guion) o, si no se pide ninguna y hay un vídeo
   activo en el canal (carpeta_video), «Shorts · <tema>» como carpetaDefecto: la app solo la usa si el proyecto no estaba ya en otra */
function carpetaDelShort(args, g) {
  const pedida = args.carpeta !== undefined ? args.carpeta : g && typeof g === 'object' ? g.carpeta : undefined;
  if (pedida !== undefined) return { carpeta: carpetaGaleria(pedida), carpetaDefecto: '' };
  const v = canalActivo();
  return { carpeta: '', carpetaDefecto: v && v.tema ? carpetaGaleria(`Shorts · ${v.tema}`) : '' };
}
/* ---------- crear_short_proyecto: el mismo guion que montar_short, pero como PROYECTO editable 9:16 en Beagu Studio ----------
   En vez de renderizar con ffmpeg, deja en app/medios/ un proxy H.264 del vídeo y en la bandeja de la app un proyecto con: un clip de vídeo por tramo
   en V1 (y V2 en «partido» y «apilado») con su audio vinculado en A1, los rótulos en las pistas de encima, UNA capa de subtítulos y el volumen medido.
   El usuario lo retoca a mano y lo exporta desde la app. */
const PROXY_COPIA_MAX = 400 * 1024 * 1024; // un MP4 H.264 hasta este tamaño se copia tal cual; si es mayor, solo se recodifica el trozo que usa el guion
const APP_FONTS = ['Anton', 'Bebas Neue', 'Archivo Black', 'Montserrat', 'Poppins', 'Bangers', 'Luckiest Guy', 'Permanent Marker', 'Oswald', 'Space Mono', 'Xmind', 'Bricolage Grotesque', 'Figtree', 'IBM Plex Mono', 'Nunito'];
const r3 = v => Math.round(v * 1000) / 1000;
/* Encuadre de un clip de vídeo en la app (frame de fw×fh sobre un vídeo W×H): a partir de la escala s (px del marco por px del vídeo) y del
   centro (cx, cy, en px del vídeo) de lo que se ve. La app dibuja con s = max(fw/W, fh/H)·zoom y desplaza con ox, oy ∈ [−1, 1] (−1 = pegado a la izquierda / arriba).
   `limites` [x0, y0, x1, y1] (px del vídeo): lo visible no se sale de ahí (la mitad izquierda de «apilado», por ejemplo). */
function frameFit(W, H, fw, fh, s, cx, cy, limites = [0, 0, W, H]) {
  const base = Math.max(fw / W, fh / H), zoom = Math.max(1, s / base), s2 = base * zoom, vw = fw / s2, vh = fh / s2;
  const [x0, y0, x1, y1] = limites;
  const left = clamp(cx - vw / 2, x0, Math.max(x0, x1 - vw)), top = clamp(cy - vh / 2, y0, Math.max(y0, y1 - vh));
  const p = W - vw > 0.5 ? left / (W - vw) : 0.5, q = H - vh > 0.5 ? top / (H - vh) : 0.5;
  return { zoom: r3(zoom), ox: r3(clamp(2 * p - 1, -1, 1)), oy: r3(clamp(2 * q - 1, -1, 1)) };
}
/* los clips de vídeo de un tramo (sin tiempos ni vínculo): { fw, fh, y (centro, px del short), pista, ...encuadre } */
function shortClips(tr, vid, px) {
  const W = px.w, H = px.h, prof = tr.prof, FG_TOP = prof.fgTop, FG_BOTTOM = prof.fgBottom;
  const byZoom = (fw, fh, y, x, yy, zoom, lim) => { const s = Math.max(fw / W, fh / H) * zoom; return { fw, fh, y, ...frameFit(W, H, fw, fh, s, x * W, yy * H, lim) }; };
  // «seguir»: claves de ox y oy (t desde el principio del tramo) que llevan el recorte tras el sujeto
  const seguido = (fw, fh, y) => {
    const c = { fw, fh, y, ...byZoom(fw, fh, y, tr.x, tr.y, tr.zoom) };
    if (!(tr.ruta && tr.ruta.length > 1)) return c;
    const pts = tr.ruta.map(([t, x, yy]) => ({ t, ...byZoom(fw, fh, y, x, yy, tr.zoom) })), keys = { ox: pts.map(p => ({ t: p.t, v: p.ox })) };
    if (Math.max(...pts.map(p => p.oy)) - Math.min(...pts.map(p => p.oy)) > 0.002) keys.oy = pts.map(p => ({ t: p.t, v: p.oy }));
    return { ...c, ox: pts[0].ox, oy: pts[0].oy, keys };
  };
  if (tr.modo === 'recorte') return [{ pista: 'V1', ...seguido(SW, SH, SH / 2) }];
  if (tr.modo === 'apilado') {
    const hw = Math.floor(W / 2), fh = SH / 2, s = SW * tr.zoom / hw, cy = tr.y * H;
    return [{ pista: 'V1', fw: SW, fh, y: fh / 2, ...frameFit(W, H, SW, fh, s, hw / 2, cy, [0, 0, hw, H]) }, { pista: 'V2', fw: SW, fh, y: fh + fh / 2, ...frameFit(W, H, SW, fh, s, W - hw / 2, cy, [W - hw, 0, W, H]) }];
  }
  const zone = tr.modo === 'entero' ? [0, 0, 1, 1] : tr.zona, [zx, zy, zw, zh] = zone;
  const cwO = zw * vid.w, chO = zh * vid.h; // la zona en px del vídeo original (su proporción es la que cuenta)
  if (tr.modo === 'partido') {
    // arriba una franja con la zona, de lado a lado (como mucho hasta el 55 % del alto); debajo el recorte de la persona
    let fw = SW, fh = SW * chO / cwO; const maxH = SH * 0.55 - FG_TOP;
    if (fh > maxH) { fh = maxH; fw = maxH * cwO / chO; }
    fw = even(fw); fh = even(fh);
    const topH = even(FG_TOP + fh), hb = SH - topH;
    const strip = { pista: 'V2', fw, fh, y: FG_TOP + fh / 2, ...frameFit(W, H, fw, fh, fw / (zw * W), (zx + zw / 2) * W, (zy + zh / 2) * H) };
    return [{ pista: 'V1', ...seguido(SW, hb, topH + hb / 2) }, strip];
  }
  // zona / entero: el plano (o su zona) de lado a lado entre los márgenes, sobre el fondo borroso
  let fw = SW, fh = SW * chO / cwO; const maxH = FG_BOTTOM - FG_TOP;
  if (fh > maxH) { fh = maxH; fw = maxH * cwO / chO; }
  fw = even(fw); fh = even(fh);
  const fy = Math.round(clamp((FG_TOP + FG_BOTTOM) / 2 - fh / 2, 0, SH - fh));
  return [{ pista: 'V1', fw, fh, y: fy + fh / 2, fondoBorroso: true, ...frameFit(W, H, fw, fh, fw / (zw * W), (zx + zw / 2) * W, (zy + zh / 2) * H) }];
}
/* proxy H.264 del vídeo original en app/medios/: copia si ya vale, o recodificado (solo el trozo que usa el guion) si no. Se reutiliza si ya existe */
async function shortProxy(G, vid = G.vid, usos = G.tramos) { // F-8: un proxy por vídeo de origen; usos = tramos y apoyos que lo usan
  const FFM = findFfmpeg(), dir = path.join(appDir(), 'app', 'medios');
  fs.mkdirSync(dir, { recursive: true });
  const st = fs.statSync(vid.file);
  const valeTal = vid.codec === 'h264' && vid.pixFmt === 'yuv420p' && /\.(mp4|m4v)$/i.test(vid.file) && (!vid.audio || ['aac', 'mp3'].includes(vid.audio.codec));
  const copia = valeTal && st.size <= PROXY_COPIA_MAX;
  const ini = copia ? 0 : Math.max(0, Math.floor(Math.min(...usos.map(t => t.desde)) - 1)), fin = Math.min(vid.dur, Math.ceil(Math.max(...usos.map(t => t.hasta)) + 1));
  const key = crypto.createHash('sha1').update([vid.file, st.size, Math.round(st.mtimeMs), copia ? 'copia' : `${ini}-${fin}`, 'v1'].join('|')).digest('hex').slice(0, 10);
  const id = 'short-' + key, rel = `medios/${id}.mp4`, out = path.join(dir, `${id}.mp4`);
  let how = 'reutilizado';
  const ok = async () => { try { return await probeVideo(out); } catch (e) { return null; } };
  let info = fs.existsSync(out) ? await ok() : null;
  if (!info) {
    how = copia ? 'copiado' : 'recodificado';
    const part = path.join(dir, `${id}.parte.mp4`);
    try {
      if (copia) fs.copyFileSync(vid.file, part);
      else {
        const vf = `fps=${vid.fpsOut},scale='min(1920,iw)':-2:flags=lanczos,format=yuv420p`;
        const enc = nv => (nv ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '21', '-b:v', '0', '-maxrate', '20M', '-bufsize', '30M', '-profile:v', 'high'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-profile:v', 'high']);
        const go = nv => run(FFM.ffmpeg, ['-hide_banner', '-nostats', '-y', '-ss', String(ini), '-t', (fin - ini).toFixed(3), '-i', vid.file, '-map', '0:v:0', ...(vid.audio ? ['-map', '0:a:0'] : []), '-vf', vf, ...enc(nv), '-g', '30',
          ...(vid.audio ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : ['-an']), '-movflags', '+faststart', part], { timeout: 1800000 });
        let r = await go(true); if (r.code !== 0) r = await go(false);
        if (r.code !== 0) throw ffFail('Preparar el vídeo para el navegador', r);
      }
      fs.renameSync(part, out);
    } finally { try { fs.rmSync(part, { force: true }); } catch (e) {} }
    info = await ok();
    if (!info) throw new Error('No se ha podido preparar el vídeo para la app (el proxy no se abre).');
  }
  // Fase G: la copia lleva la transcripción del original, desplazada (sin ella, «Subtitular pista» no encontraría palabras y Whisper puede desfasarse)
  let trans = []; try { trans = transcripcionDeCopia(vid.file, out, ini, r3(info.dur)); } catch (e) { /* sin transcripción del original (o sin app/servidor): la copia queda sin ella */ }
  return { id, rel, offset: ini, info, how, bytes: fs.statSync(out).size, trans };
}
/* ganancia (lineal) que iguala el sonido del short a −14 LUFS: la misma medida que usa montar_short */
async function shortGain(G) {
  if (!G.tramos.some(t => t.vid.audio)) return { vol: 1, nota: 'el vídeo no tiene sonido' };
  const work = workDir();
  try {
    const inputs = [], ag = [];
    G.tramos.forEach((t, k) => {
      inputs.push('-ss', t.desde.toFixed(3), '-t', t.len.toFixed(3), '-i', t.vid.file);
      const fade = Math.min(0.012, t.len / 4);
      ag.push(!t.vid.audio ? `anullsrc=r=48000:cl=stereo,atrim=duration=${t.len.toFixed(3)}[a${k}]` : `[${k}:a]atrim=duration=${t.len.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,afade=t=in:d=${fade},afade=t=out:st=${(t.len - fade).toFixed(3)}:d=${fade}[a${k}]`);
    });
    const loud = await measureLoudness(G, work, inputs, `${ag.join(';')};${G.tramos.map((t, k) => `[a${k}]`).join('')}concat=n=${G.tramos.length}:v=0:a=1[ac]`);
    if (!loud) return { vol: 1, nota: 'no se pudo medir el volumen: queda al 100 %' };
    let db = -14 - +loud.input_i; if (Number.isFinite(+loud.input_tp)) db = Math.min(db, -1.5 - +loud.input_tp); // sin pasar de −1,5 dB de pico
    const vol = clamp(Math.pow(10, db / 20), 0.05, 3);
    return { vol: r3(vol), nota: `volumen al ${Math.round(vol * 100)} % (el sonido estaba a ${String(loud.input_i).replace('.', ',')} LUFS; objetivo −14)` };
  } finally { work.done(); }
}
/* subtítulos del guion → UNA capa 'subtitulos' (cues de 2–4 palabras con el tiempo de cada una) */
function shortSubtitleLayer(G, pista) {
  const words = G.frases ? shortWords(G.frases, G.tramos) : [];
  if (!words.length) return null;
  const e = G.subEstilo, groups = wordGroups(words, e.ia ? 'ia' : e.marca ? 'palabra' : 'clasico'), mg = e.ia ? IA_ZONA_DERECHA : subMargin(e, G.prof), cues = [];
  groups.forEach((g, gi) => {
    const next = groups[gi + 1], desde = g[0].s, hasta = Math.min(G.dur, next && next[0].s - g[g.length - 1].e < 0.3 ? next[0].s : g[g.length - 1].e + 0.1);
    const ws = g.map(w => ({ w: String(w.w).replace(/\s+/g, '').replace(/[.,;:…]+$/, ''), s: w.s, e: w.e })).filter(w => w.w);
    if (!ws.length || hasta - desde < 0.05) return;
    cues.push({ desde: r3(desde), hasta: r3(hasta), texto: ws.map(w => w.w).join(' '), palabras: ws.map((w, i) => ({ texto: w.w, desde: r3(w.s), hasta: r3(Math.min(hasta, i < ws.length - 1 ? ws[i + 1].s : hasta)) })) });
  });
  if (!cues.length) return null;
  if (e.ia && !e.caja && e.resaltado !== 'caja') { // Fase H: Nunito 900 con contorno morado noche y la sombra del kit de la IA
    const st = estiloSubtitulosIA(Math.round(e.tamano), kitMarca(KIT_IA).colores, e.color_resaltado);
    return { type: 'subtitulos', name: 'Subtítulos', start: 0, end: r3(G.dur), pista, cues, x: SW / 2, y: Math.round(e.posicion * SH), ...st, fill: e.relleno, strokeW: e.borde, wrapW: SW - 2 * mg,
      ...(e.sombra > 0 ? {} : { shadow: false, shadows: [] }), ...(e.resaltado === 'ninguno' ? { hlStyle: 'none' } : {}) };
  }
  return { type: 'subtitulos', name: 'Subtítulos', start: 0, end: r3(G.dur), pista, cues, font: APP_FONTS.includes(e.fuente) ? e.fuente : 'Anton', size: Math.round(e.tamano), fill: e.relleno, stroke: '#000000', strokeW: e.caja ? 0 : e.borde,
    upper: !e.marca, align: 'center', x: SW / 2, y: Math.round(e.posicion * SH), wrapW: SW - 2 * mg, lh: 1.05,
    ...(e.sombra > 0 ? (e.suave ? { shadow: true, shadowColor: '#000000', shadowA: 0.6, shadowBlur: Math.round(e.tamano * 0.2), shadowX: 0, shadowY: Math.round(e.tamano * 0.03) } : { shadow: true, shadowColor: '#000000', shadowA: 0.7, shadowBlur: 0, shadowX: e.sombra, shadowY: e.sombra }) : { shadow: false }),
    ...(e.caja ? { box: true, boxColor: e.caja, boxPad: e.borde > 0 ? e.borde : 14, boxRadius: 0 } : {}),
    hlStyle: e.resaltado === 'caja' ? 'box' : e.resaltado === 'ninguno' ? 'none' : 'color', hlColor: e.color_resaltado };
}
/* ---------- Fase G: piezas del kit de marca en el proyecto del short ----------
   Las mismas piezas y medidas que construye la app (src/model/marca-piezas.js: tituloArriba y lugar) y la misma capa de subtítulos que «Subtitular pista»
   (src/model/defaults.js, subtitles.js y subtitles-pista.js). El ancho de cada texto se mide en el propio .ttf, sin kerning (la app lo mide en el navegador). */
const PIEZA_ANIM = { riseEm: 0.35, entrada: 0.3, subtitulo: 0.18, bz: [0, 0, 0.58, 1] };
const famPeso = (fam, peso) => (fam === 'IBM Plex Mono' ? (peso >= 600 ? 'IBM Plex Mono SemiBold' : 'IBM Plex Mono Medium') : fam === 'Nunito' ? (peso >= 900 ? 'Nunito Black' : peso >= 800 ? 'Nunito ExtraBold' : 'Nunito') : (peso >= 800 ? 'Bricolage Grotesque ExtraBold' : 'Bricolage Grotesque'));
const anchoPieza = (texto, fam, peso, size, ls = 0) => Math.max(10, medidasMarca(famPeso(fam, peso)).ancho(texto) * size + ls * Array.from(texto).length);
const metrPieza = (fam, peso) => { const m = medidasMarca(famPeso(fam, peso)); return { A: m.hAsc, D: m.hDesc }; };
/** tamaño (px) de una pieza del kit sobre el lienzo del short: el del kit de marca, o el de siempre si el archivo no lo trae */
function tamanoPieza(id, def, kitId = KIT_CO) { const K = kitMarca(kitId), t = K.piezas && K.piezas[id] && K.piezas[id].tamano; return (t && +t['1080x1920']) || def; }
/** «Vuelvo a la *montaña*» -> palabras con su marca de resaltado */
function palabrasPieza(texto) {
  const out = [], re = /\*([^*]+)\*|([^\s*]+)/g, s = String(texto || ''); let m, fin = -1;
  while ((m = re.exec(s))) {
    const ws = m[1] ? m[1].trim().split(/\s+/).map(t => ({ t, hl: true })) : [{ t: m[2], hl: false }];
    // pegado a lo anterior sin espacio («*IA*?», «¿*IA*»): es una sola palabra (igual que src/model/marca-piezas.js › palabras)
    if (m.index === fin && out.length) { const p = out[out.length - 1], w = ws.shift(); out[out.length - 1] = { t: p.t + w.t, hl: p.hl || w.hl }; }
    out.push(...ws); fin = re.lastIndex;
  }
  return out;
}
const llenarPieza = (ws, maxW, mw) => {
  const ls = []; let cur = [];
  for (const w of ws) { if (cur.length && mw(cur.concat(w).map(x => x.t).join(' ')) > maxW) { ls.push(cur); cur = []; } cur.push(w); }
  if (cur.length) ls.push(cur);
  return ls;
};
/** como text-wrap: balance de Chrome (src/model/marca-piezas.js › balancear): las líneas del reparto normal, repartidas de modo que la suma de los huecos al cuadrado sea la menor */
function balancearPieza(ws, maxW, mw) {
  const n = llenarPieza(ws, maxW, mw).length;
  if (n < 2) return llenarPieza(ws, maxW, mw);
  const memo = new Map(), ancho = (i, j) => mw(ws.slice(i, j).map(x => x.t).join(' '));
  const mejor = (i, k) => {
    const key = i * 10 + k; if (memo.has(key)) return memo.get(key);
    let best = { c: Infinity, cortes: [] };
    if (k === 1) { const w = ancho(i, ws.length); if (w <= maxW + 0.01) best = { c: (maxW - w) ** 2, cortes: [ws.length] }; }
    else for (let j = i + 1; j <= ws.length - (k - 1); j++) {
      const w = ancho(i, j); if (w > maxW + 0.01) break;
      const r = mejor(j, k - 1), c = (maxW - w) ** 2 + r.c; if (c < best.c) best = { c, cortes: [j, ...r.cortes] };
    }
    memo.set(key, best); return best;
  };
  const r = mejor(0, n); if (!isFinite(r.c)) return llenarPieza(ws, maxW, mw);
  const out = []; let i = 0; for (const j of r.cortes) { out.push(ws.slice(i, j)); i = j; }
  return out;
}
const baseDePieza = (top, lh, fam, peso, s) => { const { A, D } = metrPieza(fam, peso); return top + (lh - (A + D)) / 2 * s + A * s; };
/** las sombras del kit (text-shadow de los subtítulos) -> [[x, y, desenfoque, opacidad]…] en px para una letra de `size` px */
function sombraSuavePieza(size) {
  const K = kitMarca(), css = String((K.piezas && K.piezas.subtitulos && K.piezas.subtitulos.sombra) || 'suave: 0 .03em .04em #000a, 0 0 .3em #000a, 0 0 .8em #0005').replace(/^[^:]*:\s*/, '');
  return css.split(/\s*,\s*/).map(t => {
    const m = t.trim().split(/\s+/), em = v => parseFloat(v) || 0, al = m[3] ? parseInt(m[3].slice(1).padEnd(4, 'f').slice(3, 4).repeat(2), 16) / 255 : 1;
    return [em(m[0]), em(m[1]), em(m[2]), al];
  }).map(([x, y, b, a]) => [+(x * size).toFixed(2), +(y * size).toFixed(2), +(b * size).toFixed(2), +a.toFixed(3)]);
}
const PIEZA_ENTRA = { inAnim: 'rise', inDur: PIEZA_ANIM.entrada, inEase: 'bezier', inBz: PIEZA_ANIM.bz }, PIEZA_SALE = { outAnim: 'fade', outDur: 0.4, idle: 'none' };
/** capa de texto de una pieza con la línea base de su primera línea en `base` (px): igual que `txt` de marca-piezas.js. Devuelve { L, W } (W: ancho del texto) */
function textoPieza(c, o) {
  const ws = o.palabras || palabrasPieza(o.texto), texto = o.lineas ? o.lineas.map(l => l.map(w => w.t).join(' ')).join('\n') : ws.map(w => w.t).join(' ');
  const todas = o.lineas ? o.lineas.flat() : ws, hlIdxs = todas.map((w, i) => (w.hl ? i : -1)).filter(i => i >= 0);
  const lh = o.lh ?? 1.1, n = texto.split('\n').length, { A, D } = metrPieza(o.font, o.peso), start = r3(c.t + (o.d || 0)), spacing = (o.ls || 0) * o.s;
  const L = { type: 'text', name: o.name, text: texto, font: o.font, weight: o.peso, size: o.s, fill: o.fill, stroke: '#000000', strokeW: 0, upper: !!o.upper, lh, align: o.align || 'center', spacing: r3(spacing),
    shadow: !!o.sombra, shadowColor: '#000000', shadowA: 0.6, shadowBlur: 0, shadowX: 0, shadowY: 0, ...(o.sombra ? { shadows: o.sombra } : {}),
    ...PIEZA_ENTRA, riseY: o.rise ?? r3(PIEZA_ANIM.riseEm * c.s), ...PIEZA_SALE, start, end: r3(c.e), ...(o.extra || {}) };
  if (hlIdxs.length) Object.assign(L, { hlIdxs, hlStyle: 'color', hlColor: c.K.resalte || c.K.cianClaro, hlAt: r3(start - 0.05), hlDur: 0.01 });
  const W = Math.max(...texto.split('\n').map(l => anchoPieza(l, o.font, o.peso, o.s, spacing)));
  L.x = r3((o.align === 'left' ? o.x + W / 2 : o.x) + (o.dx || 0));
  L.y = r3(o.base - (A - D) / 2 * o.s - 0.04 * o.s + (n - 1) * lh * o.s / 2);
  return { L, W };
}
/** forma o motivo de una pieza, sin animación de entrada (aparece con la pieza) salvo `entra` */
const formaPieza = (c, o) => ({ type: 'shape', name: o.name, shape: o.shape, x: r3(o.x), y: r3(o.y), w: r3(o.w), h: r3(o.h), fill: o.fill, fill2: '#000000', grad: false, stroke: '#FFFFFF', strokeW: o.strokeW || 0, radius: r3(o.radius || 0), opacity: o.opacity ?? 1,
  shadow: false, inAnim: 'none', ...PIEZA_SALE, start: r3(c.t + (o.d || 0)), end: r3(c.e), ...(o.entra ? { ...PIEZA_ENTRA, riseY: r3(PIEZA_ANIM.riseEm * c.s) } : {}) });
function contextoPieza(t, size, kitId = KIT_CO) {
  if (kitId === KIT_IA) return { t: t.s, e: t.e, s: size, K: { ...kitMarca(KIT_IA).colores, resalte: kitMarca(KIT_IA).colores.cian, titulos: 'Nunito' } };
  const C = kitMarca().colores, p = rgbaDe(C.panel);
  return { t: t.s, e: t.e, s: size, K: { ...C, panelColor: p.hex, panelA: p.a, titulos: 'Bricolage Grotesque', mono: 'IBM Plex Mono' } };
}
/** Título de arriba (src/model/marca-piezas.js › tituloArriba): caja cian oscuro con una caja por línea y la línea discontinua; la `y` del rótulo es el borde de arriba del bloque */
function tituloArribaShort(t) {
  const s = t.size, c = contextoPieza(t, s), K = c.K, F = K.titulos, W = 700, ls = -0.01, bloqueW = SW * 0.86, top = t.y * SH;
  const lineas = balancearPieza(palabrasPieza(t.texto + (t.texto2 ? ' ' + t.texto2 : '')), bloqueW - 1.1 * s, x => anchoPieza(x, F, W, s, ls * s)), { A, D } = metrPieza(F, W);
  const fill = t.fill && t.fill !== '#FFFFFF' ? t.fill : K.textoCaja, boxColor = t.caja && t.caja !== '#E62117' ? t.caja : K.cianOscuro;
  const { L, W: wTxt } = textoPieza(c, { name: 'Título', lineas, font: F, peso: W, s, x: 0, lh: 1.62, ls, fill, base: baseDePieza(top, 1.62, F, W, s) });
  Object.assign(L, { box: true, boxLines: true, boxColor, boxPadX: r3(0.55 * s), boxPadY: r3(0.16 * s), boxH: r3(A + D + 0.32), boxDy: 0.02, boxRadius: r3(0.35 * s), boxDash: K.cianClaro });
  const wBox = wTxt + 2 * L.boxPadX, cx = t.x * SW; // izquierda / derecha: x es el borde del bloque; en el centro, su centro
  L.x = r3(t.alinear === 'izquierda' ? cx + wBox / 2 : t.alinear === 'derecha' ? cx - wBox / 2 : cx);
  if (t.alinear === 'izquierda') L.align = 'left'; else if (t.alinear === 'derecha') L.align = 'right';
  return [L];
}
/** Lugar o ruta (src/model/marca-piezas.js › lugar): panel, perfil de altura, cumbre, nombre, raya y altitud */
function lugarShort(t) {
  const s = t.size, c = contextoPieza(t, s), K = c.K, F = K.titulos, ms = K.mono, fm = 0.42 * s;
  const nombre = palabrasPieza(t.texto), debajo = t.texto2 || '', nombreW = anchoPieza(nombre.map(w => w.t).join(' '), F, 800, s), pmW = anchoPieza(debajo || ' ', ms, 500, fm, 0.05 * fm);
  const contenidoW = Math.max(0.62 * s + 0.35 * s + nombreW, pmW), panelW = contenidoW + 1.2 * s, panelH = 3.68 * s;
  const left = t.xDado ? t.x * SW : SW * 0.07, top = t.y * SH, cx = left + 0.6 * s;
  const pnTop = top + 0.4 * s, pmTop = pnTop + 1.1 * s + 0.3 * s, pmCont = pmTop + 0.03 * s + 0.3 * s;
  return [
    formaPieza(c, { name: 'Panel', shape: 'rect', x: left + panelW / 2, y: top + panelH / 2, w: panelW, h: panelH, radius: 0.3 * s, fill: K.panelColor, opacity: K.panelA }),
    formaPieza(c, { name: 'Perfil', shape: 'perfil-mini', x: left + panelW / 2, y: top + panelH - 0.15 * s - 0.225 * s, w: panelW - 1.2 * s, h: 0.45 * s, fill: K.cianClaro, strokeW: 3 }),
    formaPieza(c, { name: 'Cumbre', shape: 'cumbre', x: cx + 0.31 * s, y: pnTop + 0.55 * s, w: 0.62 * s, h: 0.54 * s, fill: K.cianClaro, entra: true }),
    textoPieza(c, { name: 'Nombre', palabras: nombre, font: F, peso: 800, s, x: cx + 0.62 * s + 0.35 * s, align: 'left', fill: K.blanco, base: baseDePieza(pnTop, 1.1, F, 800, s) }).L,
    formaPieza(c, { name: 'Raya', shape: 'rect', x: cx + contenidoW / 2, y: pmTop + 0.015 * s, w: contenidoW, h: Math.max(1, 0.03 * s), fill: K.cianClaro, opacity: 0.5, entra: true, d: 0.15 }),
    textoPieza(c, { name: 'Altitud o zona', texto: debajo, font: ms, peso: 500, s: fm, x: cx, align: 'left', ls: 0.05, fill: K.cianClaro, base: baseDePieza(pmCont, 1.1, F, 800, s), d: 0.15, rise: r3(PIEZA_ANIM.riseEm * s) }).L,
  ];
}

/* ---------- Fase H: piezas del kit «Burbujas» (src/model/marca-piezas.js › ganchoIA, mensajeIA, serieIA, fondoIA) ---------- */
const IA_ZONA_DERECHA = 130; // zona segura del kit: nada importante en los 130 px de la derecha
/** estilo de la capa de subtítulos del kit (src/model/defaults.js › LAYER_STYLE.subtitulos): Nunito 900 blanco con contorno morado noche (.12 em) y sombra morada suave */
function estiloSubtitulosIA(size, C, resalte) {
  return { font: 'Nunito', weight: 900, size, fill: C.blanco, stroke: C.moradoNoche, strokeW: +(0.12 * size).toFixed(2), shadow: true, shadowColor: C.moradoNoche, shadowA: 0.7, shadowBlur: Math.round(size * 0.3), shadowX: 0, shadowY: Math.round(size * 0.04),
    shadows: [[0, +(0.04 * size).toFixed(2), +(0.1 * size).toFixed(2), 0.9], [0, 0, +(0.35 * size).toFixed(2), 0.55]], lh: 1.08, align: 'center', spacing: 0, upper: false, wrapW: SW - 2 * 130,
    hlStyle: 'color', hlColor: resalte || C.cian, inAnim: 'rise', inDur: PIEZA_ANIM.subtitulo, inEase: 'bezier', inBz: PIEZA_ANIM.bz, outAnim: 'none', idle: 'none', agrupa: true };
}
/** Gancho: caja morado noche (radio .35 em, relleno .2 em .55 em), Nunito 900 blanco con la palabra entre *asteriscos* en cian; centro de la caja al 24 % del alto; sin entrada (desde el fotograma 0) */
function ganchoShort(t) {
  const s = t.size, c = contextoPieza(t, s, KIT_IA), K = c.K, F = K.titulos, W = 900, maxW = Math.min(SW - 2 * IA_ZONA_DERECHA, 820) - 1.1 * s;
  const lineas = balancearPieza(palabrasPieza(t.texto), maxW, x => anchoPieza(x, F, W, s));
  const { L } = textoPieza(c, { name: 'Gancho', lineas, font: F, peso: W, s, x: t.x * SW, lh: 1.15, fill: K.blanco, base: 0,
    extra: { inAnim: 'none', box: true, boxColor: K.moradoNoche, boxPadX: r3(0.55 * s), boxPadY: r3(0.3 * s), boxRadius: r3(0.35 * s), boxA: 1 } });
  L.y = Math.round(t.y * SH * 100) / 100; // el centro de la caja
  return [L];
}
/** Mensaje «Copia esto»: bocadillo de chat lila (radio .6 em, piquito abajo a la izquierda), etiqueta en Nunito 800 morado vivo (.55 em) y el texto en tinta (Nunito 700); ancho máximo 820 px; centro al 60 % del alto */
function mensajeShort(t) {
  const s = t.size, c = contextoPieza(t, s, KIT_IA), K = c.K, F = K.titulos, W = 700, fl = 0.55 * s, padX = 0.85 * s, padY = 0.65 * s, gap = 0.3 * s, lh = 1.3, maxBurbuja = 820;
  const lineas = balancearPieza(palabrasPieza(t.texto), maxBurbuja - 2 * padX, x => anchoPieza(x, F, W, s)), n = lineas.length, etiqueta = String(t.texto2 || 'Copia esto');
  const textoW = Math.max(...lineas.map(l => anchoPieza(l.map(w => w.t).join(' '), F, W, s)), 1), labelW = anchoPieza(etiqueta, F, 800, fl, 0);
  const burbujaW = Math.min(maxBurbuja, Math.max(textoW, labelW) + 2 * padX), labelH = 1.1 * fl, H = padY * 2 + labelH + gap + n * lh * s;
  const cx = t.x * SW, left = cx - burbujaW / 2, top = t.y * SH - H / 2, labelTop = top + padY, textTop = labelTop + labelH + gap;
  return [
    formaPieza(c, { name: 'Burbuja', shape: 'rect', x: cx, y: top + H / 2, w: burbujaW, h: H, radius: 0.6 * s, fill: K.lila, entra: true }),
    formaPieza(c, { name: 'Piquito', shape: 'piquito', x: left + 0.375 * s, y: top + H - 0.075 * s, w: 0.75 * s, h: 1.05 * s, fill: K.lila, entra: true }),
    textoPieza(c, { name: 'Etiqueta', texto: etiqueta, font: F, peso: 800, s: fl, x: left + padX, align: 'left', fill: K.moradoVivo, base: baseDePieza(labelTop, 1.1, F, 800, fl), d: 0.12 }).L,
    textoPieza(c, { name: 'Mensaje', lineas, font: F, peso: W, s, x: left + padX, align: 'left', lh, fill: K.tinta, base: baseDePieza(textTop, lh, F, W, s), d: 0.12 }).L,
  ];
}
/** Serie: «#01» en Nunito 800, cian, arriba a la izquierda (8 % del alto, 6 % de margen), de principio a fin */
function serieShort(t) {
  const s = t.size, c = contextoPieza(t, s, KIT_IA), K = c.K, w = anchoPieza(t.texto, K.titulos, 800, s), cx = t.x * SW;
  const { L } = textoPieza(c, { name: 'Serie', texto: t.texto, font: K.titulos, peso: 800, s, x: t.alinear === 'izquierda' ? cx : t.alinear === 'derecha' ? cx - w : cx - w / 2, align: 'left', fill: K.cian, base: 0 });
  L.y = Math.round(t.y * SH * 100) / 100; // el centro de la línea
  return [L];
}
/** Rótulo suelto de la IA: como un subtítulo (Nunito 900 blanco con contorno morado noche y la sombra del kit), centrado en (x, y) */
function rotuloIAShort(t) {
  const s = t.size, c = contextoPieza(t, s, KIT_IA), K = c.K, F = K.titulos, lineas = balancearPieza(palabrasPieza(t.texto), SW - 2 * IA_ZONA_DERECHA - 120, x => anchoPieza(x, F, 900, s));
  const { L } = textoPieza(c, { name: 'Rótulo', lineas, font: F, peso: 900, s, x: t.x * SW, lh: 1.08, fill: K.blanco, base: 0, sombra: estiloSubtitulosIA(s, K).shadows,
    extra: { stroke: K.moradoNoche, strokeW: +(0.12 * s).toFixed(2), shadowColor: K.moradoNoche, shadowA: 0.7 } });
  L.y = Math.round(t.y * SH * 100) / 100;
  return [L];
}
/** Fondo: rectángulo morado noche liso a lienzo completo, en la pista más baja (detrás del móvil) */
function fondoShort(dur) {
  const c = contextoPieza({ s: 0, e: dur }, 0, KIT_IA);
  return formaPieza(c, { name: 'Fondo', shape: 'rect', x: SW / 2, y: SH / 2, w: SW, h: SH, radius: 0, fill: c.K.moradoNoche });
}

/* ---------- subtítulos como los de «Subtitular pista» (src/model/subtitles.js y subtitles-pista.js) ---------- */
function repartirPalabrasPieza(texto, desde, hasta) {
  const ws = String(texto).split(/\s+/).filter(Boolean), total = ws.reduce((n, w) => n + w.length + 1, 0) || 1;
  let at = desde;
  return ws.map(w => { const d = (hasta - desde) * (w.length + 1) / total, o = { texto: w, desde: r3(at), hasta: r3(at + d) }; at += d; return o; });
}
/** subtitles.js › agruparCues: grupos de hasta 2 palabras / 10 letras, también tras la puntuación; `ref` y `auto` pasan a cada grupo (`ref.0`, `ref.1`…) */
function agruparCuesPieza(cues, maxPal = 2, maxCar = 10, signos = false) {
  // `signos` (kit de la IA): se quedan ¿ ? ¡ ! y las comillas, como en subtitles.js › agruparCues
  const out = [], limpia = signos ? t => t.replace(/[.,;:…]+$/, '') || t : t => t.replace(/^[¿¡"«(]+/, '').replace(/[.,;:!?…"»)]+$/, '') || t;
  for (const c of cues) {
    const ps = c.palabras && c.palabras.length ? c.palabras : repartirPalabrasPieza(c.texto, c.desde, c.hasta), grupos = [];
    let cur = []; const len = a => a.reduce((n, w) => n + limpia(w.texto).length, 0) + a.length - 1;
    for (const w of ps) {
      if (cur.length && (cur.length >= maxPal || len(cur) + 1 + limpia(w.texto).length > maxCar)) { grupos.push(cur); cur = []; }
      cur.push(w);
      if (/[.,;:!?…]["»)]?$/.test(w.texto)) { grupos.push(cur); cur = []; }
    }
    if (cur.length) grupos.push(cur);
    grupos.forEach((g, i) => {
      const o = { desde: g[0].desde, hasta: i < grupos.length - 1 ? grupos[i + 1][0].desde : c.hasta, texto: g.map(w => limpia(w.texto)).join(' '), palabras: g.map(w => ({ texto: limpia(w.texto), desde: w.desde, hasta: w.hasta })) };
      if (c.ref) o.ref = grupos.length > 1 ? c.ref + '.' + i : c.ref;
      if (c.auto != null) o.auto = o.texto;
      out.push(o);
    });
  }
  return out;
}
/** subtitles.js › normalizeCues (la parte que cuenta aquí: frases ordenadas, sin pisarse, con `ref` y `auto`) */
function normalizarCuesPieza(raw, maxT) {
  const lim = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), cues = [];
  for (const c of raw.slice(0, 1500)) {
    const texto = String(c.texto ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    let d = +c.desde, h = +c.hasta;
    if (!texto || !Number.isFinite(d)) continue;
    d = lim(d, 0, maxT); h = lim(Number.isFinite(h) ? h : d + 2, 0, maxT);
    if (h < d + 0.05) h = Math.min(maxT, d + 0.05);
    if (h <= d) continue;
    const ws = texto.split(' ');
    let palabras = Array.isArray(c.palabras) ? c.palabras.filter(w => w && String(w.texto ?? '').trim()).map(w => ({ texto: String(w.texto).trim().slice(0, 40), desde: +w.desde, hasta: +w.hasta })) : [];
    if (palabras.length !== ws.length || palabras.some(w => !Number.isFinite(w.desde))) palabras = repartirPalabrasPieza(texto, d, h);
    else { let prev = d; palabras = palabras.map((w, i) => { const a = lim(Math.max(w.desde, prev), d, h), b = lim(Number.isFinite(w.hasta) ? w.hasta : (palabras[i + 1] ? palabras[i + 1].desde : h), a, h); prev = a; return { texto: ws[i], desde: r3(a), hasta: r3(b) }; }); }
    const extra = {}; if (typeof c.ref === 'string' && c.ref) extra.ref = c.ref.slice(0, 80); if (typeof c.auto === 'string' && c.auto) extra.auto = c.auto.replace(/\s+/g, ' ').trim().slice(0, 200);
    cues.push({ desde: r3(d), hasta: r3(h), texto, palabras, ...extra });
  }
  cues.sort((a, b) => a.desde - b.desde);
  for (let i = 1; i < cues.length; i++) { const p = cues[i - 1], c = cues[i]; if (c.desde < p.hasta) { p.hasta = c.desde; p.palabras.forEach(w => { w.desde = Math.min(w.desde, p.hasta); w.hasta = Math.min(w.hasta, p.hasta); }); } }
  return cues.filter(c => c.hasta - c.desde >= 0.02);
}
/** subtitles-pista.js › cuesDeLaCapa (capa nueva): frases de la línea de tiempo -> frases de la capa (segundos desde su principio) */
function cuesDeLaCapaPieza(cues, dur) {
  const vis = cues.filter(c => c.desde < dur - 0.05);
  if (!vis.length) return null;
  const start = Math.max(0, Math.floor(vis[0].desde * 100) / 100);
  const rel = vis.map(c => ({ ...c, desde: r3(c.desde - start), hasta: r3(Math.min(c.hasta, dur) - start), palabras: c.palabras.map(w => ({ texto: w.texto, desde: r3(w.desde - start), hasta: r3(Math.min(w.hasta, dur) - start) })) }));
  const out = normalizarCuesPieza(rel, dur - start);
  return out.length ? { cues: out, start: r3(start), end: r3(Math.min(dur, start + out[out.length - 1].hasta + 0.2)) } : null;
}
/** La capa que crea «Subtitular pista» en la pista A1 (editorDefaults.subtitulos + aplicarSubtitulosPista), con las palabras de las transcripciones de las COPIAS de app/medios
 *  (`trans`: Map archivo 'medios/…' -> palabras [{ texto, desde, hasta }] en segundos de la copia). Devuelve null si no hay palabras. */
function subtitulosComoLaApp(G, layers, relDe, trans, pistaSub, pistaId, color) {
  const clips = layers.filter(L => L.type === 'audio' && L.pista === 'A1' && relDe.has(L.src)).map(L => ({ src: relDe.get(L.src), from: L.from, start: L.start, end: L.end, speed: 1 }));
  if (!clips.length) return null;
  const { cues } = servidorMod('subtitular.cjs').subtitular(clips, src => trans.get(src) || []);
  const ia = !!(G && G.ia), r = cuesDeLaCapaPieza(ia ? agruparCuesPieza(cues, 4, 24, true) : agruparCuesPieza(cues), r3(G.dur)); // el kit de la IA agrupa de 2 a 4 palabras o 24 letras
  if (!r) return null;
  if (ia) { // Fase H: la capa de «Subtitular pista» con el kit de la IA (src/model/defaults.js › LAYER_STYLE.subtitulos): Nunito 900, contorno morado noche, al 33 % del alto
    const size = tamanoPieza('subtitulos', 80, KIT_IA), C = kitMarca(KIT_IA).colores;
    return { type: 'subtitulos', name: 'Subtítulos de A1', pista: pistaSub, fuente: { pista: pistaId, nombre: 'A1' }, start: r.start, end: r.end, x: Math.round(SW / 2), y: Math.round(SH * 0.33), cues: r.cues, ...estiloSubtitulosIA(size, C, color) };
  }
  const size = tamanoPieza('subtitulos', 76), lh = 1.08, C = kitMarca().colores;
  return { type: 'subtitulos', name: 'Subtítulos de A1', pista: pistaSub, fuente: { pista: pistaId, nombre: 'A1' }, start: r.start, end: r.end, x: Math.round(SW / 2), y: Math.round(SH * 0.68), cues: r.cues,
    font: 'Bricolage Grotesque', weight: 700, size, fill: C.blanco, stroke: '#000000', strokeW: 0, shadow: true, shadowColor: '#000000', shadowA: 0.6, shadowBlur: Math.round(size * 0.3), shadowX: 0, shadowY: Math.round(size * 0.03), shadows: sombraSuavePieza(size),
    lh, align: 'center', spacing: -0.01 * size, upper: false, wrapW: Math.round(SW * 0.9), hlStyle: 'color', hlColor: color || C.cianClaro,
    inAnim: 'rise', inDur: PIEZA_ANIM.subtitulo, inEase: 'bezier', inBz: PIEZA_ANIM.bz, outAnim: 'none', idle: 'none', agrupa: true };
}

/* ---------- la copia de app/medios lleva la transcripción del original, desplazada ---------- */
/** Escribe en app/medios/transcripciones/ la transcripción de la copia `copia` (un trozo del original `origen` desde el segundo `off`, de `dur` s): la del original desplazada −off s
 *  y recortada, con el mismo formato y la misma clave que usa la app (servidor/transcripciones.cjs). Una copia que ya la tiene se deja como está.
 *  Devuelve las transcripciones de la copia (cargadas) o [] si el original no tiene ninguna. */
function transcripcionDeCopia(origen, copia, off, dur) {
  const T = transLib(), lib = whisperLib(), dir = T.dirDe(path.join(appDir(), 'app')), version = lib.VERSION || 1;
  const idO = T.identidad(origen), idC = T.identidad(copia);
  const fuentes = T.listar(dir, idO, { version }).filter(e => e.hasta > off + 0.25 && e.desde < off + dur - 0.25);
  const pasa = (d, h, a, b) => h > a && d < b;
  const mueve = (x, a, b) => ({ ...x, desde: r3(Math.max(a, x.desde - off)), hasta: r3(Math.min(b, x.hasta - off)) });
  const frase = (f, a, b) => {
    if (!Array.isArray(f.palabras) || !f.palabras.length) return pasa(f.desde - off, f.hasta - off, a, b) ? mueve(f, a, b) : null;
    const ps = f.palabras.filter(w => pasa(w.desde - off, w.hasta - off, a, b)).map(w => mueve(w, a, b));
    if (!ps.length) return null;
    return { ...mueve(f, a, b), ...(ps.length === f.palabras.length ? {} : { texto: ps.map(w => w.texto).join(' ') }), palabras: ps };
  };
  for (const e of fuentes) {
    const c = T.cargar(e, { dudosos: true }); if (!c) continue;
    const r = c.r, a = r3(Math.max(0, e.desde - off)), b = r3(Math.min(dur, e.hasta - off));
    if (b - a < 0.25) continue;
    const idioma = e.idioma || r.idioma, modelo = e.modelo || r.modelo, k = T.clave(idC, { desde: a, hasta: b, idioma, modelo, version, vocab: r.vocabulario || '' });
    if (T.listar(dir, idC, { idioma, version, modelo }).some(x => x.clave === k)) continue;
    const frases = (r.frases || []).map(f => frase(f, a, b)).filter(Boolean), segmentos = (r.segmentos || []).map(f => frase(f, a, b)).filter(Boolean);
    const voz = (r.voz || []).filter(v => Array.isArray(v) && pasa(v[0] - off, v[1] - off, a, b)).map(v => [r3(Math.max(a, v[0] - off)), r3(Math.min(b, v[1] - off))]);
    const nuevo = { ...r, idioma, modelo, duracion: r3(b - a), desde: a, segmentos, frases, ...(r.voz ? { voz } : {}),
      notaClaude: `Derivada de la transcripción de «${path.basename(origen)}» (${r3(e.desde)}–${r3(e.hasta)} s), desplazada −${r3(off)} s y recortada a la copia, el ${new Date().toLocaleDateString('es-ES')}.` };
    for (const k0 of ['dudosos', 'tam', 'mtime', 'archivo', 'clave', 'version']) delete nuevo[k0]; // la cabecera (archivo, tamaño, fecha, clave) es la de la copia: la escribe T.guardar
    T.guardar(dir, idC, k, nuevo, { version, aSrt: lib.aSrt });
  }
  return T.listar(dir, idC, { version }).map(e => T.cargar(e)).filter(Boolean);
}

/* rótulos del guion → capas de texto en las pistas de encima, sin solaparse dentro de una pista (el ancho de los alineados a un lado es aproximado) */
function shortTextLayers(G, firstTrack) {
  const lastEnd = []; const out = [];
  for (const t of [...G.textos].sort((a, b) => a.s - b.s)) {
    // Fase G: con la marca, el título de arriba y «lugar o ruta» son las piezas de la app (varias capas: cada una, en su pista, de abajo arriba)
    // Fase H: con el kit burbujas, gancho, mensaje, serie y rótulo son las piezas de la app (el mensaje, cuatro capas)
    const pieza = G.ia ? (t.estilo === 'gancho' ? ganchoShort(t) : t.estilo === 'mensaje' ? mensajeShort(t) : t.estilo === 'serie' ? serieShort(t) : rotuloIAShort(t))
      : G.marca && t.estilo === 'caja' ? tituloArribaShort(t) : G.marca && t.estilo === 'lugar' ? lugarShort(t) : null, nCapas = pieza ? pieza.length : 1;
    let k = 0; while (Array.from({ length: nCapas }, (_, i) => lastEnd[k + i] || 0).some(e => e > t.s + 1e-6)) k++;
    for (let i = 0; i < nCapas; i++) lastEnd[k + i] = Math.max(lastEnd[k + i] || 0, t.e);
    if (pieza) { pieza.forEach((L, i) => out.push({ ...L, pista: `V${firstTrack + k + i}` })); continue; }
    const lines = t.texto.split(/\r?\n/), n = lines.length, h = n * t.size * 1.05, wTxt = Math.max(...lines.map(l => l.length)) * t.size * 0.46;
    const cy = t.y * SH + h / 2 - t.size * 0.1, cx = t.alinear === 'izquierda' ? t.x * SW + wTxt / 2 : t.alinear === 'derecha' ? t.x * SW - wTxt / 2 : t.x * SW;
    const caja = !!t.caja;
    out.push({ type: 'text', pista: `V${firstTrack + k}`, text: G.marca ? sinAsteriscos(t.texto) + (t.texto2 ? '\n' + t.texto2 : '') : t.texto, start: r3(t.s), end: r3(t.e), x: Math.round(cx), y: Math.round(cy), font: G.marca ? 'Bricolage Grotesque' : 'Anton', size: Math.round(t.size), fill: G.marca && t.estilo === 'caja' && t.fill === '#FFFFFF' ? kitMarca().colores.textoCaja : t.fill, upper: false, align: t.alinear === 'izquierda' ? 'left' : t.alinear === 'derecha' ? 'right' : 'center', lh: 1.05,
      ...(caja && G.marca ? { box: true, boxColor: t.caja === '#E62117' ? kitMarca().colores.cianOscuro : t.caja, boxPad: Math.round(t.size * 0.3), boxRadius: Math.round(t.size * 0.35), stroke: '#000000', strokeW: 0, shadow: false }
        : G.marca && t.borde == null ? { stroke: '#000000', strokeW: 0, shadow: true, shadowColor: '#000000', shadowA: 0.6, shadowBlur: Math.round(t.size * 0.2), shadowX: 0, shadowY: Math.round(t.size * 0.03) }
        : caja ? { box: true, boxColor: t.caja, boxPad: t.borde != null ? t.borde : 16, boxRadius: 0, stroke: '#000000', strokeW: 0, shadow: false } : { stroke: '#000000', strokeW: t.borde != null ? t.borde : 7, shadow: true, shadowColor: '#000000', shadowA: 0.4, shadowBlur: 0, shadowX: 3, shadowY: 3 }),
      inAnim: 'pop', inDur: 0.2, outAnim: 'fade', outDur: 0.15 });
  }
  return { layers: out, tracks: lastEnd.length };
}
async function buildShortProject(args) {
  const G = await loadGuion(args), g = typeof args.guion === 'string' ? JSON.parse(args.guion) : (args.guion !== undefined ? args.guion : args), t0 = Date.now();
  const proxies = new Map(); // F-8: un proxy por vídeo de origen (el de los tramos y el de los planos de apoyo)
  for (const v of G.vids) proxies.set(v.file, await shortProxy(G, v, [...G.tramos, ...G.apoyos].filter(t => t.vid === v)));
  for (const a of G.apoyos) if (!proxies.has(a.vid.file)) proxies.set(a.vid.file, await shortProxy(G, a.vid, G.apoyos.filter(x => x.vid === a.vid)));
  if (G.dividida) { const D = G.dividida; proxies.set(D.pantalla.file, await shortProxy(G, D.pantalla, G.tramos.map(t => ({ desde: Math.max(0, t.desde + D.desfase), hasta: t.hasta + D.desfase })))); } // Fase H: la grabación de pantalla, aparte
  const gain = await shortGain(G), layers = [];
  const secondClip = !!G.dividida || G.tramos.some(t => t.modo === 'partido' || t.modo === 'apilado');
  G.tramos.forEach((tr, i) => {
    const px0 = proxies.get(tr.vid.file), px = px0.info, off = px0.offset, hasSound = !!(tr.vid.audio && px.audio);
    if (G.dividida) { // Fase H: como «Colocar como cámara» y «Colocar como pantalla» (src/model/pantalla-dividida.js): la cámara llena el tercio de arriba y la pantalla va entera y centrada en los dos tercios de abajo
      const D = G.dividida, pp = proxies.get(D.pantalla.file), link = `tramo${i + 1}`, start = r3(tr.off), end = r3(tr.off + tr.len), r = pp.info.h / pp.info.w, ancho = Math.min(SW, DIVIDIDA.panH / r);
      const enc = frameFit(px.w, px.h, SW, DIVIDIDA.camH, Math.max(SW / px.w, DIVIDIDA.camH / px.h) * tr.zoom, tr.x * px.w, tr.y * px.h);
      layers.push({ type: 'video', name: `Tramo ${i + 1} · cámara`, src: px0.id, pista: 'V1', start, end, from: r3(tr.desde - off), x: SW / 2, y: DIVIDIDA.camH / 2, w: SW, fh: DIVIDIDA.camH, frame: true, zoom: enc.zoom, ox: enc.ox, oy: enc.oy, rot: 0, ...(hasSound ? { link, silent: true } : {}) });
      layers.push({ type: 'video', name: `Tramo ${i + 1} · pantalla`, src: pp.id, pista: 'V2', start, end, from: r3(Math.max(0, tr.desde + D.desfase - pp.offset)), x: SW / 2, y: DIVIDIDA.panY + DIVIDIDA.panH / 2, w: Math.round(ancho * 100) / 100, frame: false, rot: 0, ph: r, silent: true });
      if (hasSound) layers.push({ type: 'audio', name: `Sonido tramo ${i + 1}`, src: px0.id, pista: 'A1', start, end, from: r3(tr.desde - off), vol: gain.vol, link });
      return;
    }
    const link = `tramo${i + 1}`, start = r3(tr.off), end = r3(tr.off + tr.len), from = r3(tr.desde - off), clips = shortClips(tr, tr.vid, px);
    clips.forEach(c => layers.push({ type: 'video', name: `Tramo ${i + 1}${clips.length > 1 ? (c.pista === 'V1' ? ' · abajo' : ' · arriba') : ''} (${tr.modo})`, src: px0.id, pista: c.pista, start, end, from, x: SW / 2, y: Math.round(c.y), w: c.fw, fh: c.fh, frame: true, zoom: c.zoom, ox: c.ox, oy: c.oy, ...(c.keys ? { keys: Object.fromEntries(Object.entries(c.keys).map(([p, l]) => [p, l.map(k => ({ t: r3(tr.off + k.t), v: k.v, ease: 'linear' }))])) } : {}),
      ...(hasSound ? { link, silent: true } : {}), ...(c.fondoBorroso ? { fondoBorroso: true } : {}), ...(i > 0 && tr.trans ? { trans: tr.trans } : {}), ...(tr.tapar ? { tapar: tr.tapar.map(z => z.map(r3)) } : {}) }));
    if (hasSound) layers.push({ type: 'audio', name: `Sonido tramo ${i + 1}`, src: px0.id, pista: 'A1', start, end, from, vol: gain.vol, link });
  });
  // planos de apoyo (F-8): vídeo sin sonido en una pista justo encima de las de los tramos (la voz sigue siendo la del tramo)
  const apTrack = secondClip ? 3 : 2;
  G.apoyos.forEach((a, j) => {
    const pa = proxies.get(a.vid.file), c = shortClips(a, a.vid, pa.info)[0];
    layers.push({ type: 'video', name: `Apoyo ${j + 1} (${a.modo})`, src: pa.id, pista: `V${apTrack}`, start: r3(a.off), end: r3(a.off + a.len), from: r3(a.desde - pa.offset), x: SW / 2, y: Math.round(c.y), w: c.fw, fh: c.fh, frame: true, zoom: c.zoom, ox: c.ox, oy: c.oy, silent: true,
      ...(c.fondoBorroso ? { fondoBorroso: true } : {}), ...(a.tapar ? { tapar: a.tapar.map(z => z.map(r3)) } : {}) });
  });
  // música de fondo: capa de audio en A2 con el volumen ya bajado (el proyecto no tiene ducking ni fundidos por clip)
  const media = [...proxies.entries()].map(([f, pr]) => ({ id: pr.id, kind: 'video', name: path.basename(f), file: pr.rel, w: pr.info.w, h: pr.info.h, dur: r3(pr.info.dur) }));
  let notaMusica = '';
  if (G.musica) {
    const ext = path.extname(G.musica.file).toLowerCase(), rel = `medios/musica_${libId(path.basename(G.musica.file, ext)) || 'pista'}${ext}`, dest = path.join(appDir(), 'app', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(G.musica.file).size) fs.copyFileSync(G.musica.file, dest);
    const mm = mediaFromFile(rel); media.push(mm);
    const vol = r3(clamp(G.musica.volumen * 0.5, 0.02, 1)), fin = r3(Math.min(G.dur, mm.dur || G.dur));
    layers.push({ type: 'audio', name: `Música · ${G.musica.nombre}`, src: mm.id, pista: 'A2', start: 0, end: fin, from: 0, vol });
    notaMusica = `Música «${G.musica.nombre}» en A2 al ${Math.round(vol * 100)} % (la mitad del volumen indicado, para que no tape la voz). En el proyecto no hay ducking ni fundido final: ${mm.dur && mm.dur < G.dur ? `la pista dura ${s1(mm.dur)} s y se acaba antes del final. ` : ''}Bájala a mano al final, o exporta con montar_short, que sí lo aplica. `;
  }
  const notaVoz = G.voz ? 'Voz limpia (viento): el modelo de proyectos no tiene filtros de audio por clip, así que solo se aplica al exportar con ffmpeg (montar_short); en este proyecto el sonido va sin limpiar. ' : '';
  const base = (secondClip ? 3 : 2) + (G.apoyos.length ? 1 : 0), textos = shortTextLayers(G, base); layers.push(...textos.layers);
  // subtítulos: con la marca y sin estilo propio, la capa de «Subtitular pista» (palabras de la transcripción de la copia, con `ref` y `auto` para «Actualizar subtítulos»); si no, la de siempre
  const subPista = `V${base + textos.tracks}`, idA1 = Math.random().toString(36).slice(2, 10), relDe = new Map([...proxies.values()].map(p => [p.id, p.rel])), trans = new Map();
  if ((G.marca || G.ia) && g && g.subtitulos_estilo == null && !Array.isArray(g.subtitulos) && g.subtitulos !== false) {
    for (const pr of proxies.values()) if (pr.trans && pr.trans.length) trans.set(pr.rel, transLib().palabrasDe(pr.trans));
  }
  let sub = trans.size ? subtitulosComoLaApp(G, layers, relDe, trans, subPista, idA1, G.color) : null;
  if (!sub) sub = shortSubtitleLayer(G, subPista);
  if (sub) layers.push(sub);
  else if (G.frases) G.avisos.push('Ninguna frase de los subtítulos cae dentro de los tramos.');
  // Fase H: el kit de la IA lleva el fondo morado noche en la pista más baja (V1), detrás de todo: lo demás sube una pista
  const vo = G.ia ? 1 : 0, V = n => 'V' + (n + vo);
  if (G.ia) { for (const L of layers) if (typeof L.pista === 'string' && L.pista[0] === 'V') L.pista = V(+L.pista.slice(1)); layers.unshift({ ...fondoShort(G.dur), pista: 'V1' }); }
  // pistas con id propio (la capa de subtítulos recuerda la suya) y las transcripciones de las copias (panel «Medios»)
  const cuantas = k => Math.max(0, ...layers.map(L => (typeof L.pista === 'string' && L.pista[0] === k ? +L.pista.slice(1) || 0 : 0)));
  const tracks = [...Array.from({ length: cuantas('V') }, (_, i) => ({ id: Math.random().toString(36).slice(2, 10), kind: 'video', name: 'V' + (i + 1) })), ...Array.from({ length: cuantas('A') }, (_, i) => ({ id: i === 0 ? idA1 : Math.random().toString(36).slice(2, 10), kind: 'audio', name: 'A' + (i + 1) }))];
  const T0 = trans.size || [...proxies.values()].some(p => p.trans && p.trans.length) ? transLib() : null;
  const transcripciones = T0 ? [...proxies.values()].flatMap(pr => (pr.trans || []).map(e => { const r = T0.resumen(e, e.r); return { id: r.clave, medio: pr.id, archivo: r.archivo, desde: r.desde, dur: r.dur, palabras: r.palabras, frases: r.frases, ...(r.idioma ? { idioma: r.idioma } : {}) }; })) : [];
  const nombre = String(args.nombre || `Short · ${g && g.nombre ? g.nombre : G.nombre}`).slice(0, 80);
  const fpsOk = [25, 30, 50, 60].reduce((a, b) => (Math.abs(b - G.vid.fps) < Math.abs(a - G.vid.fps) ? b : a));
  const escena = { aspect: '9:16', ...(G.ia ? { kit: G.kit } : {}), bg: 'solido', bgColor: G.ia ? G.fondo : '#000000', dur: r3(G.dur), fps: fpsOk, file: G.nombre, media, ...(transcripciones.length ? { transcripciones } : {}), tracks, layers };
  const errs = [...checkMediaList(media), ...checkLayers(layers, { motion: true, items: readLibrary(), media })];
  if (errs.length) throw new Error('El proyecto del short tiene errores:\n- ' + errs.join('\n- '));
  const { carpeta, carpetaDefecto } = carpetaDelShort(args, g);
  const { dir } = writeInbox('animacion', nombre, escena, carpeta ? { carpeta } : carpetaDefecto ? { carpetaDefecto } : {});
  const p = G.pub || {};
  const vidMsg = [...proxies.values()].map(pr => `${path.join(appDir(), 'app', pr.rel)} (${pr.how}, ${(pr.bytes / 1048576).toFixed(1).replace('.', ',')} MB, ${pr.info.w}×${pr.info.h}${pr.offset ? `, solo desde el segundo ${pr.offset} del original` : ''})`).join('; ');
  return withWarnings(`Proyecto del short creado: «${nombre}» (Mis animaciones${enCarpeta(carpeta)}${carpetaDefecto ? `, en la carpeta «${carpetaDefecto}» si no estaba ya en otra` : ''}, 1080×1920, ${s1(G.dur)} s, ${G.tramos.length} tramo${G.tramos.length === 1 ? '' : 's'}). Enviado a Beagu Studio (${dir}): si la app está abierta aparece en unos segundos; si no, la próxima vez que se abra. Si Claude ya había creado uno con este nombre, lo sustituye.\n`
    + `Vídeo${proxies.size > 1 ? 's' : ''} para la app: ${vidMsg}. Tramos: ${guionSummary(G)}.\n`
    + `Pistas: ${G.ia ? 'V1 = fondo morado noche, ' : ''}${V(1)} ${secondClip ? `/ ${V(2)} ` : ''}= ${G.dividida ? 'cámara (con su audio vinculado en A1) / grabación de pantalla (sin sonido), una pareja por tramo' : 'vídeo de cada tramo (con su audio vinculado en A1)'}, ${G.apoyos.length ? `${V(apTrack)} = planos de apoyo (${G.apoyos.length}, sin sonido propio), ` : ''}${textos.layers.length ? `${V(base)}${textos.tracks > 1 ? '–' + V(base + textos.tracks - 1) : ''} = rótulos (${textos.layers.length}), ` : ''}${sub ? `${V(base + textos.tracks)} = subtítulos (${sub.cues.length} frases cortas, ${sub.fuente ? 'como los de «Subtitular pista»: se pueden actualizar en la app' : 'de ' + G.fuente}). ` : 'sin subtítulos. '}${transcripciones.length ? `Transcripción de la copia: ${transcripciones.length} (derivada de la del original, desplazada). ` : ''}Sonido: ${gain.nota}. ${notaVoz}${notaMusica}Tiempo: ${Math.round((Date.now() - t0) / 1000)} s.\n`
    + `{{autor}} lo retoca en la app (cambiar el encuadre de un tramo, mover rótulos, el estilo de los subtítulos…) y lo exporta desde ahí; la posición de los rótulos alineados a un lado es aproximada. Con editar_animacion puedes cambiar capas por su nombre o número (listar_proyectos).`
    + (p.titulo ? `\nPublicación (guárdala para cuando lo exporte): «${p.titulo}»${p.descripcion ? ` · ${String(p.descripcion).slice(0, 200)}` : ''}${Array.isArray(p.hashtags) && p.hashtags.length ? ' · ' + p.hashtags.map(h => '#' + String(h).replace(/^#+/, '')).join(' ') : ''}` : '') + textoSujeto(G), G.avisos);
}

/* ---------- transcripción con Whisper (transcribir_medio) ----------
   Usa el mismo código que el servidor de Node de la app (app/servidor/whisper.cjs): whisper.cpp con el modelo ggml-large-v3, en
   este ordenador y sin internet; la tarjeta gráfica si cabe y, si no, la CPU. Tarda del orden de lo que dura el vídeo: la
   transcripción sigue en segundo plano en el conector y la herramienta devuelve el avance si pasan unos segundos. Solo lee el
   vídeo indicado y solo escribe en app/medios/transcripciones/ (y la carpeta temporal). */
const AUDIO_EXT = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.weba'];
const crypto = require('crypto');
let WHISPER = null;
function whisperLib() {
  if (WHISPER) return WHISPER;
  const cands = [];
  try { cands.push(path.join(appDir(), 'app', 'servidor', 'whisper.cjs')); } catch (e) { /* sin app: se usa el de al lado (código fuente) */ }
  cands.push(path.join(__dirname, '..', '..', 'servidor', 'whisper.cjs'));
  const f = cands.find(c => { try { return fs.existsSync(c); } catch (e) { return false; } });
  if (!f) throw new Error('Esta versión de Beagu Studio no trae Whisper (falta app/servidor/whisper.cjs). Actualiza la carpeta de la app.');
  const real = require(f);
  // las pruebas ponen un Whisper de mentira (el mismo módulo que usa servidor.mjs)
  return (WHISPER = process.env.BEAGU_MOTOR_FALSO ? { ...real, ...require(path.resolve(process.env.BEAGU_MOTOR_FALSO)).whisper } : real);
}
/* la caché de transcripciones es el mismo código que usa la app (app/servidor/transcripciones.cjs): misma clave, mismas carpetas, mismo formato */
let TRANS = null;
function transLib() {
  if (TRANS) return TRANS;
  const cands = [];
  try { cands.push(path.join(appDir(), 'app', 'servidor', 'transcripciones.cjs')); } catch (e) { /* sin app: se usa el de al lado (código fuente) */ }
  cands.push(path.join(__dirname, '..', '..', 'servidor', 'transcripciones.cjs'));
  const f = cands.find(c => { try { return fs.existsSync(c); } catch (e) { return false; } });
  if (!f) throw new Error('Esta versión de Beagu Studio no trae las transcripciones guardadas (falta app/servidor/transcripciones.cjs). Actualiza la carpeta de la app.');
  return (TRANS = require(f));
}
const TRANSCRIPCIONES = new Map(); // clave -> { estado, p, msg, promesa, resultado, error }
function mediaPath(ruta) {
  if (!ruta) throw new Error('Falta «ruta»: la ruta completa del vídeo o audio, p. ej. C:\\Users\\…\\Vídeos\\final.mp4.');
  const file = path.resolve(String(ruta).trim().replace(/^["']|["']$/g, ''));
  let st; try { st = fs.statSync(file); } catch (e) { throw new Error(`No existe «${file}».`); }
  if (!st.isFile() || ![...VIDEO_EXT, ...AUDIO_EXT].includes(path.extname(file).toLowerCase())) throw new Error(`«${file}» no es un vídeo ni un audio.`);
  return { file, st };
}
const ESPERA_TRANSCRIPCION = () => (Number(process.env.BEAGU_TRANSCRIPCION_ESPERA) || 40000);
function textoTranscripcion(r, { detalle, desde, hasta, jsonFile, srtFile, dur, cache, aviso = '', rapido = false }) {
  const fr = r.frases.filter(f => !f.dudoso && (!(desde || hasta) || (f.hasta > desde && f.desde < (hasta || Infinity))));
  const MAX = 700;
  const dud = (r.dudosos || []).filter(d => !(desde || hasta) || (d.hasta > desde && d.desde < (hasta || Infinity)));
  const lineas = fr.slice(0, MAX).map(f => `[${s1(f.desde)}–${s1(f.hasta)}] ${f.texto}` + (detalle === 'palabras' ? '\n    ' + f.palabras.map(w => `${w.texto}@${s1(w.desde)}`).join(' ') : ''));
  return (aviso ? aviso + '\n\n' : '') + (dud.length ? `DUDOSO (Whisper repite o inventa; no va a subtítulos ni shorts): ${dud.map(d => `${s1(d.desde)}–${s1(d.hasta)} s (${d.motivo}, ${d.palabras} palabras)`).slice(0, 8).join('; ')}.\n\n` : '') + (rapido ? 'BORRADOR con el modelo rápido (turbo): vale para elegir qué contar; para subtítulos o textos definitivos transcribe el tramo elegido SIN «modelo» (modelo normal).\n' : '')
    + `Transcripción (${r.idioma}, Whisper ${r.modelo}${cache ? ', guardada de antes' : `, ${r.dispositivo}, ${r.segundosDeProceso} s de proceso`}): ${fr.length} frases en ${s1(dur)} s. Tiempos en segundos del archivo.\n`
    + `Guardada con el tiempo de CADA palabra en:\n  ${jsonFile}\n  ${srtFile}\n`
    + `Es la misma que usa la app (panel «Medios»): analizar_video, montar_short y crear_short_proyecto la encuentran solas (no hace falta pasarla en «transcripcion») y sus subtítulos salen con los tiempos exactos.\n\n`
    + lineas.join('\n') + (fr.length > MAX ? `\n… (${fr.length - MAX} frases más en el .json)` : '')
    + ((x => (x ? '\n\n' + x : ''))(bloquePrivacidad(fr)));
}
/** al texto de una transcripción se le añade el bloque de cifras que no cuadran con el GPX (P.10) */
function conDatos(texto, r, file, args) {
  const fr = (r.frases || []).filter(f => !f.dudoso), b = bloqueDatos(fr, file, args.gpx, args.huso);
  return b ? texto + '\n\n' + b : texto;
}
async function transcribeMedia(args) {
  const lib = whisperLib(), modelo = args.modelo === 'rapido' ? 'rapido' : '', est = lib.estado(modelo);
  if (!est.listo) throw new Error(est.motivo + ' (instalar-whisper.ps1, en la carpeta app de Beagu Studio; se descarga una sola vez, unos 4 GB).');
  const { file, st } = mediaPath(args.ruta);
  const desde = Math.max(0, +args.desde || 0), hasta = Math.max(0, +args.hasta || 0), idioma = /^[a-z]{2,3}$|^auto$/.test(String(args.idioma || '')) ? String(args.idioma) : 'es';
  if (hasta && hasta <= desde) throw new Error('«hasta» tiene que ser mayor que «desde».');
  const detalle = args.detalle === 'palabras' ? 'palabras' : 'frases';
  // la misma caché que la app: la clave identifica el archivo exacto (ruta + tamaño + fecha), el tramo, el idioma, el modelo y la versión de los tiempos
  const T = transLib(), version = lib.VERSION || 1, id = T.identidad(file), vocab = lib.vocabulario ? lib.vocabulario().hash : '', key = T.clave(id, { desde, hasta, idioma, modelo: est.modelo, version, vocab });
  const outDir = T.dirDe(path.join(appDir(), 'app')), { json: jsonFile, srt: srtFile } = T.rutas(outDir, id, key);
  const salida = (r, cache, rango = null) => conDatos(textoTranscripcion(r, { aviso: est.aviso || '', rapido: !!est.rapido, detalle, desde: rango ? rango[0] : 0, hasta: rango ? rango[1] : 0, jsonFile: rango ? rango.json : jsonFile, srtFile: rango ? rango.json.replace(/\.json$/, '.srt') : srtFile, dur: rango ? rango[1] - rango[0] : r.duracion, cache }), r, file, args);
  // ya hecha antes (mismo archivo exacto, mismo tramo e idioma; o una guardada que cubre el tramo): no se vuelve a transcribir
  let job = TRANSCRIPCIONES.get(key);
  if (job && job.estado === 'listo') return salida(job.resultado, true); // ya hecha en esta sesión
  if (!job) {
    const guardadas = T.listar(outDir, id, { idioma, version, modelo: est.modelo }), hit = guardadas.find(e => e.clave === key) || (hasta > desde ? T.quienCubre(guardadas, desde, hasta) : null), c = hit && T.cargar(hit);
    if (c) { const rango = hit.clave === key ? null : Object.assign([desde, hasta], { json: hit.json }); return salida(c.r, true, rango); }
    job = { estado: 'en curso', p: 0, msg: 'Preparando…', inicio: Date.now(), nombre: path.basename(file) };
    job.promesa = lib.transcribir(file, { desde, hasta, idioma, modelo, onProgreso: (p, m) => { job.p = p; if (m) job.msg = m; } })
      .then(r => {
        T.guardar(outDir, id, key, r, { version, aSrt: lib.aSrt });
        T.anotar(r); // P.2: después de guardar (el archivo queda como lo dio Whisper)
        job.estado = 'listo'; job.resultado = r;
      })
      .catch(e => { job.estado = 'error'; job.error = e.message || String(e); });
    TRANSCRIPCIONES.set(key, job);
  }
  await Promise.race([job.promesa, new Promise(r => setTimeout(r, ESPERA_TRANSCRIPCION()))]);
  if (job.estado === 'error') { TRANSCRIPCIONES.delete(key); throw new Error(job.error); }
  if (job.estado === 'listo') return salida(job.resultado, false);
  return `Sigue transcribiendo «${job.nombre}»: ${Math.round(job.p * 100)} % (${job.msg}), ${Math.round((Date.now() - job.inicio) / 1000)} s hasta ahora. Whisper tarda más o menos lo que dura el vídeo. `
    + 'Vuelve a llamar a transcribir_medio con los mismos argumentos para ver cómo va (no se empieza otra).';
}

const coma = n => String(Math.round(n * 100) / 100).replace('.', ',');

/* ---------- guía: un resumen corto y el detalle por secciones (guia_beagu_studio({ seccion })) ---------- */
const GUIDE = {
  resumen: `# Beagu Studio · resumen
App de {{autor}}, para los vídeos de su canal: miniaturas y motion graphics que monta en DaVinci Resolve.
- crear_animacion (1920×1080) y crear_miniatura (1280×720): se guardan solas en la app; el mismo nombre sustituye la que creó Claude; "carpeta":"…" la guarda en esa carpeta. editar_animacion: cambia solo lo indicado, sin reenviar la escena.
- kit_de_marca: colores, tipografías y piezas de la marca.
- ver_escena: imagen pintada con el motor de la app; úsala antes de dar algo por bueno. exportar_miniatura: JPG final. sacar_fotogramas: fotogramas de un vídeo.
- crear_elemento / listar_elementos / borrar_elemento: biblioteca de formas, iconos y grupos.
- listar_proyectos / borrar_proyecto: las de Claude. leer_proyecto / ver_proyecto: cualquiera, también las de {{autor}}.
- explorar_videos: lista sus vídeos. analizar_video / ver_short / montar_short: shorts verticales con ffmpeg (sección shorts: varios vídeos, voz limpia, música, «seguir», "tomas":"limpias"). crear_short_proyecto: el mismo guion como proyecto editable.
- separar_brutos, leer_brutos, guion_de_montaje: vídeos largos (sección brutos).
- transcribir_medio (un vídeo o audio con Whisper), transcribir_carpeta (cola y guion del día), carpeta_video (carpetas del canal por vídeo), limpiar_tomas (tomas falsas, con vista previa), km_altitud (km y altitud de cada clip con el GPX), buscar_en_transcripciones, subtitular_pista: sección transcripcion.
- guardar_publicacion / guardar_srt: capítulos, títulos, descripción y .srt (también traducidos) para YouTube (sección youtube).
- leer_gpx: datos de una ruta GPX/TCX; la capa {"type":"ruta","gpx":"…"} la anima (sección timeline).
- Las respuestas avisan de lo no válido: léelas.

Lo básico: x, y son el CENTRO de la capa (origen arriba a la izquierda); las capas van de atrás hacia delante (cada una, en su pista de vídeo: V1 abajo, la última encima; ver «Pistas» en la sección capas).
{ "bg":"transparente", "dur":6, "layers":[
  { "type":"text", "text":"SEMANA 1", "y":480, "size":170, "inAnim":"up", "start":0.2 },
  { "type":"shape", "shape":"underline", "y":600, "w":620, "h":70, "fill":"{{resalte}}", "strokeW":16, "inAnim":"wipe", "start":0.6 } ] }

Para el detalle pide una sección: guia_beagu_studio({ "seccion": "…" }):
escena (fondos, tiempos y fotogramas clave para mover, girar o escalar a mitad de escena), capas (texto, formas, stickers, fotos, contadores), timeline (horas y ruta GPX),
estilo (colores y tipografías del canal), biblioteca (formas, iconos y grupos), editar (editar_animacion), miniaturas (variantes y JPG), shorts (sacar un short del vídeo final), transcripcion (Whisper y tomas falsas), youtube (capítulos, títulos, .srt), todo.`,

  escena: `## Escena de animación (crear_animacion)
{ "bg": "topo" | "montana" | "lago" | "neon" | "solido" | "transparente" | "chroma",
  "dim": 0.15,          // oscurecer el fondo (0–0.8)
  "bgColor": "#12232B", // solo con bg "solido"
  "dur": 10,            // segundos (opcional: si falta se calcula)
  "aspect": "16:9",     // opcional: "16:9" (1920×1080), "9:16" (1080×1920, Shorts y Reels), "1:1" (1080×1080) o "4:5" (1080×1350)
  "file": "2026-10_tema_animacion",  // nombre de exportación (AAAA-MM_tema_tipo)
  "layers": [ ...capas, de atrás hacia delante ] }
Para usarla encima del vídeo en DaVinci: "bg":"transparente".
En vertical (9:16) deja libres la franja de arriba (10 %), la de abajo (25 %: título y descripción) y la derecha (18 %: botones): ahí la tapa el móvil.
Miniatura (crear_miniatura): { "bgType":"color"|"gradient", "bg1":"#101820", "bg2":"#0B2A2F", "bgAngle":135, "file", "layers" }. Variantes A/B/C y JPG final: sección «miniaturas».

## Tiempos de cada capa (solo animaciones)
"start": s, "end": s,
"inAnim": pop | fade | up | down | left | right | zoom | spin | drop | wipe | type | draw | blur | mask | stretch | flip | flash | none, "inDur": 0.6,
"outAnim": pop | fade | up | down | left | right | zoom | wipe | blur | mask | flip | none, "outDur": 0.4,
"idle": none | float | pulse | wiggle | sway | spin | blink (parpadea 0,4 s sí / 0,4 s no, como el cursor de un campo de texto)
"inEase" / "outEase" (curva, opcional): suave | expo (enérgica, la de los motion graphics modernos) | back (se pasa y vuelve) | elastic | bounce | linear | bezier (curva propia: "inBz":[x1,y1,x2,y2] / "outBz", como cubic-bezier de CSS; puede pasarse de 0–1).
Más animaciones: inAnim "grow" (crece desde cero, sin fundido) y "slide" (desliza desde la izquierda su propio ancho, con fundido); outAnim "sink" (baja un 30 % de su alto y se desvanece).
"fx": [{ "tipo":"press"|"ring"|"popgiro"|"bob", "at":1.2, "dur"?, "rep"?, "amt"? }] = efectos puntuales a los "at" s de aparecer la capa: press (se encoge y vuelve), ring (campanilla: balanceo que se apaga), popgiro (pop con giro), bob (saltito; rep 0 = sin fin).
"pivX"/"pivY" (0–1, 0,5 = centro): punto del recuadro alrededor del que giran y escalan la capa y sus efectos. "weight" (100–900): peso de un texto (Bricolage Grotesque 400/500/600/800, Figtree 400–800).
Sombra: "shadowSpread" (expansión en px, solo formas) y "shadowEsc":true (la sombra crece y se encoge con la capa).
Grupos compuestos: una forma con "cont":"id" (+ "px","py" = su punto en reposo) compone como UN solo elemento (opacidad, posición, giro, escala y salida propias) las capas con "en":"id".
"inAmt" / "outAmt" (intensidad, opcional, 1 = normal): multiplica la distancia, el zoom o el giro (2 = el doble de recorrido).
## Fotogramas clave (movimiento libre, solo animaciones)
"keys": { "x": [{ "t":1, "v":300 }, { "t":3, "v":1500, "ease":"expo" }], "y": [...], "rot": [...], "scale": [...], "opacity": [...] }
  También con claves: w, h, radius, strokeW, shadowX/Y/Blur/Spread/A, chars (letras visibles de un texto: tecleo con ritmo propio, ease hold) y los colores fill, stroke, shadowColor ("#RRGGBB" o "#RRGGBBAA", se mezclan con alfa premultiplicado).
- t en segundos DE LA ESCENA (no desde start); v = valor (x, y en px; rot en grados; scale 1 = normal, y con claves puede pasar de 0 a negativo (la capa se voltea, como un rebote de CSS); opacity 0–1).
- "ease" = curva para ir de esa clave a la siguiente: suave (por defecto) | linear | expo | back | hold (salta sin transición) | bezier con "bz":[x1,y1,x2,y2].
- Forma corta: "x": [[1, 300], [3, 1500, "expo"]]. Una propiedad con claves ignora su valor fijo ("x", "rot"…).
- Las entradas y salidas (inAnim, outAnim) se suman encima. Úsalas para aparecer; las claves, para desplazamientos,
  zooms lentos (scale 1 → 1.15 en toda la escena = push-in) y cambios a mitad de escena.
"scale": escala fija de la capa (1 = normal). "mblur": true = desenfoque de movimiento al exportar (movimientos rápidos).
## Texto por trozos y palabra resaltada (solo animaciones, capas text)
"split": letter | word | line → la entrada (inAnim) se aplica a cada letra, palabra o línea, una detrás de otra;
"splitDelay": segundos entre una y la siguiente (0.04 letras, 0.1 palabras, 0.2 líneas por defecto).
"hlWord": "RODILLA" (una palabra del texto), "hlStyle": color | box, "hlColor": "#E62117", "hlAt": 2.5 (segundo de la escena):
  en ese instante la palabra cambia de color o le sale una caja detrás con un rebote (subtítulos, frases clave).
"matte": alpha | inverse (todas las capas): la capa solo se ve dentro (o fuera) de la capa JUSTO ANTERIOR en "layers",
  que hace de molde y no se pinta sola (foto dentro de un texto, texto que se revela con una forma que se mueve con "keys").
"inAnim":"draw" dibuja también las formas básicas: rect, circle, badge, burst, arrow (contorno y luego el relleno) y ring, underline, curve (el trazo).
- blur = de desenfocado a nítido; mask = sale de detrás de su propio recuadro (texto que asoma bajo una línea);
  stretch = entra estirado y se asienta; flip = gira en 3D sobre su eje vertical; flash = destello de luz al aparecer;
- wipe revela de izquierda a derecha (barras que crecen); type = máquina de escribir (texto);
- draw dibuja una FORMA de la biblioteca trazo a trazo, como a mano.`,

  capas: `## Pistas (animaciones)
La línea de tiempo de {{autor}} tiene pistas como DaVinci: V1, V2… (vídeo, textos y gráficos; V1 es la de abajo y se dibuja detrás, Vn encima) y A1, A2… (audio). Cada capa es un clip en una pista y los clips de una misma pista no se solapan en el tiempo.
- Sin «pista», cada capa va en su propia pista, en el orden de «layers»: la primera en V1, la siguiente en V2… Es lo normal y se ve igual que siempre.
- Con "pista":"V2" (en crear_animacion, editar_animacion y las capas nuevas) el clip va a esa pista (se crean las que falten). Sirve para poner varios clips seguidos en la misma pista: "pista":"V2" en un texto de 0 a 3 s y en otro de 3 a 6 s.
- Si dos clips de una misma pista se solaparían, el nuevo pasa a una pista propia y la respuesta lo avisa. Los clips de audio (A1…) solo se pueden mover con editar_animacion: {"capa":"voz","pista":"A2"}.
- listar_proyectos enseña la pista de cada capa entre corchetes. Una máscara (matte) usa la capa que se dibuja justo antes: la de la pista de debajo.

## Coordenadas
x, y = CENTRO de la capa; origen arriba a la izquierda. rot en grados, opacity 0–1. Animación 1920×1080, miniatura 1280×720.
Fusión (todas, opcional): "blend": screen (aclara: luces, destellos) | multiply (oscurece) | overlay | lighter (brillo) | soft-light | color-dodge.
Sombra (todas): "shadow":true, "shadowColor":"#000000", "shadowA":0.6, "shadowBlur":20, "shadowX":0, "shadowY":8.

TEXT: { "type":"text", "text":"HOLA\\nsegunda línea", "font":"Anton", "size":100, "fill":"#FFFFFF",
  "stroke":"#000000", "strokeW":8, "upper":true, "italic":false, "align":"center", "lh":1.05, "spacing":0,
  "grad":true, "fill2":"#FF4D1A", "box":true, "boxColor":"#E62117", "boxPad":16, "boxRadius":10 }
  Fuentes: ${FONTS.join(', ')}.
  CONTADOR: "counter":true, "text":"+#°" (# = número), "cfrom":0, "cto":110, "cdur":1.5, "cdec":0, "cease":"out"|"inout"|"linear", "cdelay":0.
    Horas: "cfmt":"time", "cfrom":"10:30", "cto":"12:30".
SHAPE: { "type":"shape", "shape":"rect"|"circle"|"ring"|"arrow"|"curve"|"underline"|"burst"|"badge"|<forma de la biblioteca>,
  "w":300, "h":80, "fill":"#FFD400", "stroke":"#FFFFFF", "strokeW":0, "radius":12, "grad":true, "fill2":"#000000", "fade":true }
  ring (círculo a mano), curve (flecha curva), underline (subrayado) y las formas de la biblioteca son trazos: color = fill, grosor = strokeW.
  arrow apunta a la derecha (gíralo con rot). fade = degradado transparente hacia arriba.
STICKER (icono sobre un círculo de color; no hay emojis): { "type":"sticker", "icon":"rodilla", "fill":"#22D3C5", "size":140 }
  Iconos animados: ${BUILTIN_ICONS.join(', ')}; y los iconos de la biblioteca (por su id).
IMAGE (hueco para una foto que pondrá {{autor}}): { "type":"image", "w":640, "h":480, "hint":"Foto de la cima" }
ELEMENTO (grupo de la biblioteca): { "type":"elemento", "nombre":"<id>", "x":960, "y":540, "start":1, "escala":1 }
FASES (gráfico de fases/etapas, solo animaciones): { "type":"fases", "title":"CÓMO PREPARAR UNA RUTA", "subtitle":"3 fases",
  "phases":[ {"label":"FASE 01", "name":"MOVILIDAD", "detail":"Semana 1", "color":"#22D3C5", "shape":"esfera", "icon":"rodilla", "start":1.0},
    {"label":"FASE 02", "name":"FUERZA", "detail":"Semanas 2 a 4", "color":"#FFB020", "shape":"esfera", "icon":"mancuerna", "start":1.75},
    {"label":"FASE 03", "name":"IMPACTO", "detail":"Últimas 2 semanas", "color":"#FF4D6D", "shape":"esfera", "icon":"rayo", "start":2.5} ],
  "speed":1, "hold":4, "orbit":true, "outro":true }
SUBTITULOS (todos los subtítulos de un vídeo en UNA sola capa, solo animaciones): { "type":"subtitulos", "start":0, "end":74,
  "cues":[ { "desde":0.93, "hasta":1.41, "texto":"Bueno,", "palabras":[ {"texto":"Bueno,","desde":0.93,"hasta":1.31} ] },
           { "desde":1.95, "hasta":4.58, "texto":"y este sería el segundo,", "palabras":[ {"texto":"y","desde":1.95,"hasta":2.37}, … ] } ],
  "font":"Montserrat", "size":58, "fill":"#FFFFFF", "stroke":"#000000", "strokeW":10, "hlStyle":"color"|"box"|"none", "hlColor":"#FFD400", "wrapW":1690 }
  Los tiempos de "cues" y de sus "palabras" son segundos DESDE EL PRINCIPIO DE LA CAPA (con "start":0 son los de la animación, y los de transcribir_medio si el vídeo empieza en 0).
  En cada instante se ve SOLO la frase activa (desde ≤ t < hasta), con la palabra que suena resaltada, y NADA durante los silencios: deja hueco entre frases donde haya una pausa.
  Se estila como un texto (font, size, fill, stroke, strokeW, upper, shadow, box…); "wrapW" = ancho (px) a partir del que la frase pasa a dos líneas (0 = una línea).
  Posición por defecto: abajo (y = 82 % del alto; en vertical, 62 %). Con las frases de transcribir_medio ("frases" del .json) puedes pasarlas tal cual en "cues".
  inAnim/outAnim (por defecto none) se aplican a cada frase. Una capa en vez de una por palabra: la línea de tiempo queda limpia y se edita en el inspector (lista de frases).
TABLA (tabla del dinamómetro, solo animaciones): { "type":"tabla", "title":"DINAMÓMETRO", "subtitle":"Prueba 1",
  "colA":"Antes", "colB":"Después", "colorA":"#B9C6CF", "colorB":"#F5A524", "unit":"N", "threshold":80,
  "rows":[ {"name":"Extensión de rodilla", "a":294, "b":282, "pct":95, "start":1.2},
    {"name":"Flexión de rodilla", "a":217.3, "b":160, "pct":73, "start":4.2} ],
  "focus":true, "summary":true, "hold":3, "outro":true }
VIDEO y AUDIO (clips de un archivo de la carpeta app/medios, solo animaciones): primero la lista "media" de la escena y luego las capas que apuntan a ella.
  { "aspect":"9:16", "media":[ { "id":"final", "kind":"video", "name":"final.mp4", "file":"medios/final.mp4", "w":1920, "h":1080, "dur":600 } ],
    "layers":[ { "type":"video", "src":"final", "start":0, "dur":6.5, "from":312.4, "fh":1920, "zoom":1.3, "ox":-0.4, "oy":0, "link":"t0", "pista":"V1" },
               { "type":"audio", "src":"final", "start":0, "dur":6.5, "from":312.4, "vol":1, "link":"t0", "pista":"A1" } ] }
  - "src" = id del medio de "media" (o directamente la ruta "medios/archivo.mp4": se registra sola, midiéndola con ffprobe si está). El archivo tiene que estar ya en app/medios (el navegador abre H.264/MP4 y WebM; un .mov del iPhone hay que convertirlo antes).
  - Tramo: "from" = segundo del archivo donde empieza el clip; "start" = segundo de la animación donde aparece; el final es "end" o "dur" (si faltan, lo que queda del archivo desde "from", o 5 s). La animación se alarga si no se da "dur" en la escena.
  - Encuadre (vídeo): el marco mide "w"×"fh" (por defecto toda la escena); "zoom" ≥ 1 acerca; "ox" y "oy" (−1 a 1) mueven el recorte (−1 = pegado a la izquierda o arriba, 1 = a la derecha o abajo). "vol" 0–3. Lo del vídeo no lleva animación de entrada ni de salida.
  - Un vídeo con su sonido son DOS capas con el mismo "src", el mismo tramo y el mismo "link" (cualquier texto): la de vídeo y la de audio. Se mueven, recortan y borran juntas, y el vídeo no suena por su cuenta. Sin "link" ni capa de audio, el vídeo suena solo.
  - "pista": el vídeo en V1… (debajo de los textos), el audio en A1… Dos clips de una misma pista no se solapan: seguidos en V1, y lo que se superpone, en otra pista.
  - "fondoBorroso":true (detrás del clip, copia del mismo vídeo a pantalla completa, ampliada, desenfocada y oscurecida) y "tapar":[[x, y, w, h], …] (fracciones 0–1 del plano original que se desenfocan) quedan guardados en el vídeo.
  - editar_animacion también cambia las capas video/audio (start, dur, from, vol, zoom, ox, oy, pista…) y puede traer "media" para añadir medios nuevos.`,

  timeline: `## Macro: línea de tiempo con horas (solo animaciones)
{ "type":"timeline",
  "points":[ {"time":"10:30","label":"Salida"}, {"time":"12:30","label":"Cima"}, {"time":"18:15","label":"Vuelta"} ],
  "title":"MI DÍA DE RUTA",     // opcional
  "start":0.8,                  // segundo en que empieza
  "duration":6,                 // segundos que tardan las barras en total (se reparte según las horas)
  "y":640, "x0":220, "x1":1700, // posición de la pista
  "colors":["#22D3C5","#FFB020","#FF4D6D"],
  "clock":true }                // reloj grande que va contando las horas
Se convierte en capas normales (pista, barras con wipe, puntos, horas, etiquetas y reloj) que {{autor}} puede editar.

## Macro: ruta GPS (solo animaciones)
leer_gpx({ "ruta":"D:\\\\…\\\\ruta.gpx" }) da km, desnivel, altitud, tiempos, ritmo y pulso (.gpx o .tcx). Para animarla:
{ "type":"ruta", "gpx":"D:\\\\…\\\\ruta.gpx",
  "title":"VUELTA A LA MONTAÑA",     // opcional
  "start":0.6, "duration":8,       // el trazado se dibuja en esos segundos
  "x":640, "y":560, "w":1080, "h":880,   // rectángulo del mapa (centro y tamaño; se encaja sin deformar)
  "color":"#22D3C5", "colorPunto":"#FFB020",
  "perfil":true,                   // o {"x":1500,"y":840,"w":700,"h":260}; false lo quita
  "contadores":true }              // km y desnivel que suben al ritmo del punto
Se convierte en capas normales: Trazado (se dibuja), Salida, Llegada, Punto (con claves), Perfil de altitud (se rellena) y contadores. A la derecha van título, contadores y perfil (pensado para 1920×1080).`,

  estilo: `## Estilo del canal (kit de marca «{{marca}}»; kit_de_marca da todos los valores)
- Los 4 colores: cian oscuro {{oscuro}} (cajas y paneles), cian claro {{resalte}} (resalte, líneas y acentos), papel de mapa #E9F4F6 (paneles de datos) y tinta #0D2329 (texto sobre papel).
  Texto sobre cian oscuro: #EEFAFC. Etiquetas sobre papel: #1A6E7C. Blanco para los textos grandes sobre el vídeo.
- Tipografías: Bricolage Grotesque (700 y 800) para títulos y textos grandes, en minúsculas normales; IBM Plex Mono (500 y 600) para datos pequeños: altitud, etiquetas, números de lista.
  Es lo que llevan por defecto los textos y los subtítulos que crees (font, sombra suave y resalte cian {{resalte}} si no indicas otra cosa).
- Hay un segundo kit, «{{marca2}}» (canal de TikTok, {{usuario2}}): fuente Nunito (700, 800 y 900), morado noche {{noche}}, morado vivo {{vivo}}, cian {{acento}}, lila {{claro}} y tinta {{tinta}}. Las capas que crees en ese canal usan la fuente "Nunito" y estos colores; para los shorts, "marca":"burbujas" (sección shorts).
- Dos estilos: «track» (subtítulos, título de arriba, portada y partes; la ruta discontinua como motivo) y «perfil de altura» (lugar o ruta, datos y antes/después; el perfil de montaña como motivo).
- Entradas: sube un poco (0,35 em) mientras aparece, 0,30 s; los subtítulos 0,18 s. Escalonadas (0,12–0,26 s entre bloques) que se quedan quietas unos segundos.
- Sombra suave en vez de contorno duro. Firma del canal: @micanal.
- Antes del kit: turquesa #22D3C5, ámbar #FFB020, coral #FF4D6D, amarillo #FFD400, rojo #E62117; Anton y Archivo Black en mayúsculas. Siguen valiendo si {{autor}} los pide.`,

  biblioteca: `## Biblioteca: elementos reutilizables (crear_elemento)
Lo que la app no tiene se crea UNA vez y queda guardado: {{autor}} lo ve en los menús (formas en Forma, iconos en Sticker,
grupos en Elementos) y tú lo usas por su id (el nombre en minúsculas con guiones). Mismo nombre = lo sustituye.
Mira antes listar_elementos: puede que ya exista. Después de crearlo, compruébalo con ver_escena({ "elemento":"<id>" }).

IMPORTANTE: un dibujo (subrayado doble, círculo a mano, flecha con curva, garabato, tachón, pincelada…) es UNA SOLA CAPA.
Nunca lo imites con muchas capas pequeñas: créalo como FORMA.

- FORMA: dibujo de trazos SVG que es una capa de tipo shape. Se estira al ancho y alto de la capa; color = fill, grosor = strokeW.
  { "tipo":"forma", "nombre":"Subrayado doble", "descripcion":"…",
    "forma": { "viewBox":"0 0 400 60", "trazos":[ {"d":"M5 20 Q200 5 395 18"}, {"d":"M60 48 Q210 36 360 45", "grosor":0.7} ] } }
  Cada trazo: "d" (el atributo d de un <path>; usa curvas Q o C para que parezca a mano) y, si hace falta:
  - "grosor": multiplica el grosor de la capa para ese trazo (0.5 = la mitad);
  - "ahusado": perfil de grosor a lo largo del trazo, también multiplicando el de la capa: {"inicio":0.2,"fin":1.5}
    o una lista repartida de principio a fin, p. ej. [0.9, 2, 4.6, 0] (fino, se ensancha y acaba en punta).
    Una pincelada es UN trazo con ahusado: no la dibujes con polígonos rellenos.
  - "relleno":true lo rellena.
  Con "inAnim":"draw" los trazos se dibujan uno detrás de otro EN EL ORDEN de la lista (los rellenos se descubren
  desde su primer punto hacia el más lejano); "inDur" es lo que tarda el dibujo entero.
  Uso: {"type":"shape","shape":"subrayado-doble","x":960,"y":620,"w":700,"h":100,"fill":"#FFD400","strokeW":14,"inAnim":"draw","inDur":1.2}
- ICONO: dibujo que se usa como icono de sticker (blanco sobre el círculo de color). Trazos como la forma, pero sin ahusado;
  "grosor" va en unidades del viewBox (por defecto viewBox/12: con 24 → 2, como los iconos Lucide).
  { "tipo":"icono", "nombre":"Tienda de campaña", "icono": { "viewBox":"0 0 24 24", "trazos":[ {"d":"M3 20 L12 4 L21 20 Z"} ] } }
  Uso: {"type":"sticker","icon":"tienda-de-campana","fill":"#1F7A4D"}
- GRUPO: varias capas distintas ya montadas (un rótulo, un marcador, un bloque de datos). No sirve para dibujar.
  { "tipo":"grupo", "nombre":"Marcador de km", "para":"animacion"|"miniatura"|"ambos",
    "capas":[ ...capas text/shape/sticker/image en un lienzo 1920×1080 y con tiempos desde 0 ] }
  Campos editables (opcional): "campos":[{ "id":"nombre", "etiqueta":"Nombre del canal", "tipo":"texto"|"imagen"|"color", "capa":"Insignia: nombre", "valor":"Mi canal" }].
  - "capa": el nombre (name) de una capa del grupo, su número o una lista de ellas. "prop": por defecto text (texto), src (imagen) o fill (color); un color también admite stroke, shadowColor o boxColor.
  - "inicial": nombre de la capa que recibe la primera letra del texto (el «L» del avatar de un comentario).
  - "valor": el que sale en el formulario (si falta, el de la capa). En la app, al insertar el grupo sale un formulario corto con estos campos.
  - Al usarlo: {"type":"elemento","nombre":"…","campos":{"nombre":"La Mochila","foto":"avatar"}} cambia solo lo indicado. Vale en crear_animacion y en "nuevas" de editar_animacion.
    Una imagen se indica con la clave de una foto del propio elemento (las de "imagenes") o con el id de una foto de la app.
  Para un grupo diseñado en vertical añade "lienzo":"9:16" (capas en 1080×1920; "ancla":{"x":540,"y":960}): en una escena 9:16 queda a su tamaño (escala 1) y el uso es {"type":"elemento","nombre":"…","x":540,"y":960}.
  Uso: {"type":"elemento","nombre":"marcador-de-km","x":960,"y":540,"start":2,"escala":1}
  (sin x, y queda donde se diseñó; en miniaturas se escala solo de 1920 a 1280).`,

  editar: `## Editar una animación o miniatura ya creada (editar_animacion)
Cambia solo lo indicado; lo demás se queda como está (incluido lo que {{autor}} haya retocado a mano).
Vale con las que creó Claude y también con las que {{autor}} hizo a mano (la app guarda antes una copia de seguridad en app/copias/ y lo avisa). Mira las capas con listar_proyectos (las de Claude) o con leer_proyecto (cualquiera: número, tipo, nombre y el documento compacto, de la última copia); ver_proyecto pinta cualquiera.
{ "nombre":"Ruta del mirador", "tipo":"animacion",
  "escena": { "dur": 8 },                                  // campos de la escena
  "capas": [ { "capa":"RUTA DEL PEÑALARA", "start":1.0 },   // por nombre (si varias se llaman igual, todas)…
             { "capa":3, "fill":"#FF4D6D", "inDur":0.8 },   // …o por número (0 = la de más atrás)
             { "capa":"Rectángulo", "eliminar":true } ],
  "nuevas": [ { "type":"text", "text":"@micanal", "y":980, "size":48, "start":2 } ] }
Se aplica en cuanto la app está abierta. Para cambios grandes es mejor crearla de nuevo con el mismo nombre.`,

  shorts: `## Shorts: del vídeo final al MP4 vertical listo para subir
{{autor}} te da la ruta del vídeo final (y la transcripción, o un .srt/.txt con el mismo nombre al lado). Tú eliges el trozo,
decides el encuadre de cada plano y dejas el MP4 en Vídeos\\Shorts\\ con su .txt de publicación. {{autor}} solo lo sube.
No pasa por DaVinci ni por Beagu Studio. Necesita ffmpeg (winget install Gyan.FFmpeg).

1. analizar_video({ "ruta":"C:\\…\\final.mp4" }) → datos, transcripción con segundos y una vista general.
   Si no hay transcripción, hazla tú con transcribir_medio (Whisper, sección transcripcion) y pásala en "transcripcion".
   Elige el trozo con la transcripción: un GANCHO en los 2 primeros segundos (una frase que intrigue, un dato, una pregunta),
   una idea completa y un final claro. De 30 a 60 s si {{autor}} no pide otra cosa (máximo 180 s). Puedes juntar varios trozos.
2. analizar_video({ "ruta":…, "desde":312, "hasta":368 }) → los PLANOS del tramo (cambios de plano) y un fotograma de cada uno.
   Para medir una zona con texto: analizar_video({ "ruta":…, "tiempos":[330.5] }) → fotograma grande con cuadrícula al 10 %.
   Con un tramo, mide también al sujeto de cada plano (sin GPU): x, y, zoom y ancho recomendados y un estado: ok, cara_cortada_en_origen, sin_sujeto o sujeto_se_mueve. Usa esa x en vez de adivinarla.
3. Escribe el guion, mira el resultado con ver_short y corrige hasta que esté bien.
4. montar_short(guion) → MP4 1080×1920 y .txt. Revisa los fotogramas que devuelve y dile a {{autor}} la ruta.
   crear_short_proyecto(guion) → en vez del MP4, un PROYECTO editable 9:16 en Beagu Studio (mismo guion, mismas comprobaciones). Con "carpeta":"Shorts · Mirador" (fuera del guion o dentro) va a esa carpeta de «Mis animaciones» (se crea sola; hasta 40 caracteres). Sin ella, con un vídeo activo (carpeta_video) va sola a «Shorts · <tema>» si no estaba ya en otra; sin vídeo activo se queda donde estaba. Vale igual en crear_animacion y crear_miniatura. Elige:
   · {{autor}} quiere retocar el short a mano (cambiar un encuadre, mover un rótulo, el estilo de los subtítulos) → crear_short_proyecto; él exporta desde la app.
   · Exportación rápida, sin retoques, lista para subir → montar_short (más rápido y con el .txt de publicación).
   El proyecto lleva: un clip de vídeo por tramo en V1 (y V2 en «partido» y «apilado») con su audio vinculado en A1; el encuadre en el zoom/ox/oy de cada clip;
   «zona» y «entero» con "fondoBorroso":true; "tapar" en cada clip; los rótulos como textos en las pistas de encima; UNA capa de subtítulos; y el volumen ya igualado a −14 LUFS.
   Antes prepara un vídeo H.264 en app/medios (copia si ya vale; si no, recodifica solo el trozo que usa el guion). Después puedes tocarlo con editar_animacion.

## Encuadre: uno por tramo (parte un plano en varios tramos si cambia lo que hay que enseñar)
En vertical, un plano 16:9 recortado solo enseña el 32 % del ancho. Elige por este ORDEN de preferencia
(a {{autor}} no le gusta un recuadro pequeño con mucho desenfoque arriba y abajo):
1. "recorte" (por defecto): el plano llena la pantalla, centrado en "x" (0–1 del ancho; normalmente la cara de {{autor}}).
   Opcional "zoom" (1–4) para acercar e "y" (0–1). Si el plano tiene un texto corto (un dato, una lista, un rótulo),
   úsalo igual y REHAZ EL TEXTO con "textos" (abajo): lo lees en el plano y lo escribes encima del short.
   Si del rótulo original asoma un trozo dentro del recorte, bórralo con "tapar":[[x, y, w, h], …] (fracciones del plano,
   se desenfoca ese rectángulo; ajústalo a las letras y no lo pongas sobre la cara) y, si aún se nota, pon encima un texto rehecho.
   Si {{autor}} se mueve dentro del plano (el móvil en la mano), pon "seguir":true en el tramo (o en el guion): el recorte lo acompaña, suavizado y con zona muerta (en crear_short_proyecto, claves ox/oy). Entre cortes, un tramo por plano con su "x".
   Si la respuesta dice «cara cortada en el origen», la cara ya está cortada en el vídeo original y ningún reencuadre lo arregla: usa "entero" (plano completo con fondo desenfocado), acorta el tramo o descártalo. El detector es OpenCV con Python (instalar-deteccion.ps1, una vez).
2. "partido": arriba una franja con "zona":[x, y, w, h] (el gráfico o el texto, de lado a lado) y debajo el recorte de {{autor}}
   ("x", "y", "zoom") llenando el resto. Sin desenfoque. Para un gráfico o algo que no se pueda reescribir. El recorte de abajo
   no puede enseñar otra vez la zona cortada: ajústalo con "zoom"/"y" o bórrala con "tapar".
3. "apilado": la mitad izquierda del plano arriba y la derecha abajo, cada una a lo ancho (comparaciones lado a lado).
   Cada mitad pierde un poco por arriba y por abajo ("y" y "zoom" eligen qué parte): solo si lo importante está en su centro.
4. "zona" (entero ajustado): "zona":[x, y, w, h] ampliada de lado a lado sobre el plano desenfocado. Elige SIEMPRE el rectángulo
   más pequeño que contenga todo lo relevante (zoom máximo sin perder información): así la franja es más alta y hay menos
   desenfoque. Para lo que no se puede partir (una comparación con una imagen o un vídeo a cada lado, un gráfico ancho).
5. "entero": el plano completo sobre el desenfoque. Último recurso, solo si no se puede recortar nada: el texto queda al 56 %.
Reglas: NUNCA cortes texto, motion graphics ni la cara. Si un texto queda por debajo de unos 40 px de alto en el short, rehazlo
o usa una zona más ajustada. Nada importante en lo que tapa la interfaz de la plataforma (ver_short lo marca en rojo). Con "zona" y
"entero" el plano va entre el margen de arriba y los subtítulos.

## Quitar silencios y respiros (jump cuts) — "silencios" y "ritmo"
Lo que más retiene en un short de una persona hablando: saltar las pausas. En el guion (vale en montar_short, ver_short y crear_short_proyecto):
  "silencios": true                                  // para todo el short, con 0,35 s de pausa mínima y 0,08 s de margen
  "silencios": { "minimo": 0.35, "margen": 0.08 }    // pausas de más de "minimo" s se saltan, dejando "margen" s a cada lado
  "tramos":[{ "desde":312, "hasta":368, "encuadre":"recorte", "x":0.5, "silencios": false }]   // por tramo: false lo deja entero; un objeto cambia los valores
  "ritmo": "dinamico"                                // opcional: cada salto alterna zoom ×1 y ×1,12 para que no parezca un corte pelado
Cada tramo se parte en subtramos que saltan las pausas (y la pausa de antes de la primera palabra y de después de la última). Las pausas salen de las
palabras de la transcripción guardada del vídeo (hazla con transcribir_medio si no la hay), si no de sus rangos de voz y, de respaldo, de silencedetect
de ffmpeg ("ruido": -35 dB por defecto, solo para ese respaldo). Si la transcripción no cubre el tramo se usa ffmpeg. Los subtítulos palabra a palabra
se pasan solos a través de los cortes. En crear_short_proyecto cada subtramo es un clip de vídeo con su audio vinculado (máximo 150 en total). La duración
del short es la de DESPUÉS de saltar las pausas (máximo 3 minutos): puedes pedir más material del que cabría. "ritmo":"dinamico" solo cambia el zoom en
"recorte", "apilado" y "partido" (en "zona" y "entero" no hay zoom). La respuesta dice cuántas pausas y segundos se han quitado en cada tramo.

## Plataforma ("plataforma" en el guion, por defecto "youtube")
Pon "plataforma" en el guion (también en ver_short) y todo sale de su perfil: la zona roja, el hueco del plano y la posición de los
subtítulos. Una plataforma que no existe da error.
- "youtube" (Shorts): arriba 15 %, abajo 15 %, y los botones solo tapan la mitad inferior derecha (14 % del ancho desde el 50 % del alto).
- "tiktok": arriba 12 %, abajo 25 %, botones 18 % del ancho desde el 40 % del alto.
- "instagram" (Reels): arriba 14 %, abajo 20 %, botones 15 % del ancho desde el 45 % del alto.
Todo va centrado en el ancho completo (1080): planos, rótulos y subtítulos. Los subtítulos quedan encima del margen de abajo; si su
bloque cruza la columna de botones, se estrechan por los DOS lados por igual (nunca se desplazan).
AHORRO: si un retoque es solo de posición o estilo, no vuelvas a revisar fotogramas; revisa como mucho una hoja por short.

## Textos rehechos ("textos" en el guion)
[ { "texto":"PESO INICIAL: 69,5 KG", "desde":166.2, "hasta":208.6, "estilo":"caja", "x":0.03, "y":0.30, "tamano":86, "alinear":"izquierda" },
  { "texto":"1) CALOR", "desde":172.2, "hasta":208.6, "x":0.04, "y":0.375, "tamano":90, "alinear":"izquierda" } ]
- "desde"/"hasta" en segundos del vídeo original: cuando aparece en el plano o cuando {{autor}} lo dice. Una lista que se va
  completando = un texto por línea, cada uno con su "desde".
- "x", "y" (0–1 del short): por defecto CENTRADO en el ancho completo (x 0,5) y arriba (y 0,2). "alinear": "centro" (por defecto),
  "izquierda" ("x" es el borde izquierdo) o "derecha" ("x" es el borde derecho). "y" entre el margen de arriba y el de abajo de la
  plataforma (se avisa si no). No tapes la cara: debajo de ella (pecho) suele haber sitio. "\\n" parte líneas.
- "estilo" del rótulo. CON LA MARCA (por defecto; "estilo":"marca" en el guion): "caja" (o "titulo") = título de arriba: caja cian oscuro {{oscuro}} de esquinas
  redondeadas, texto #EEFAFC en Bricolage Grotesque 700 (56 px) y línea discontinua cian claro debajo, centrado al 11 % desde arriba; "*palabra*" la pone en
  cian claro {{resalte}}. "lugar" = panel de «lugar o ruta»: panel cian oscuro al 82 %, triangulito de cumbre, "texto" (el nombre, Bricolage 800) y "texto2"
  (altitud o zona, IBM Plex Mono 500 en cian claro) y un perfil pequeño; 67 px, abajo a la izquierda (x 0,05; y 0,56). "rotulo" = blanco con sombra suave
  (76 px), sin contorno. Escríbelos en minúsculas normales (no en mayúsculas). CON "estilo":"clasico" en el guion (lo de antes): "rotulo" blanco con borde
  negro ("color" cambia el relleno) o "caja" (texto blanco sobre una caja roja #E62117; "color" cambia la caja), Anton, "tamano" en px (84), en mayúsculas.
- "borde": grosor del contorno en px (0 = sin contorno; 7 por defecto en "rotulo"; en una caja es el margen de la caja, 16).
  "caja": "#RRGGBB" pone una caja de ese color detrás de cualquier rótulo (y "color" sigue siendo el relleno del texto).

## Guion
{ "video":"C:\\…\\final.mp4", "nombre":"rodilla-semana-1",
  "tramos":[ { "desde":312.4, "hasta":318.9, "encuadre":"recorte", "x":0.42 },
             { "desde":318.9, "hasta":324.0, "encuadre":"zona", "zona":[0.05, 0.62, 0.55, 0.3] },
             { "desde":341.0, "hasta":352.5, "encuadre":"entero" } ],
  "subtitulos":[ { "desde":312.4, "hasta":315.0, "texto":"¿Se puede volver a correr después de romperte el cruzado?" } ],
  "publicacion":{ "titulo":"…", "descripcion":"…", "hashtags":["shorts","montaña","ruta"] } }
- Los tiempos son SEGUNDOS DEL VÍDEO ORIGINAL; se pasan solos a los del short a través de los cortes.
- Sin "subtitulos" se usa el .srt que hay junto al vídeo; "subtitulos": false = sin subtítulos. Corrige la transcripción
  si tiene errores (nombres, cifras) pasándola en "subtitulos".
- Opcional "estilo": "marca" (por defecto: Bricolage Grotesque, cian claro {{resalte}}, sombra suave; ver kit_de_marca) o "clasico" (Anton, amarillo y rojo de antes).
- Opcional "color_resaltado": "{{resalte}}" (el cian claro de la marca por defecto; con "estilo":"clasico", "#FFD400").
- Opcional "plataforma": "youtube" (por defecto), "tiktok" o "instagram" (sección Plataforma) y "subtitulos_estilo" (abajo).

## Subtítulos
Palabra a palabra, quemados en el vídeo. CON LA MARCA (por defecto): grupos de hasta 2 palabras o 10 caracteres (se corta en la puntuación) en Bricolage
Grotesque 700 de 76 px, minúsculas normales, blancos SIN contorno y con sombra suave, la palabra que suena en cian claro {{resalte}}, centrados al 68 % del alto;
cada grupo sube un poco y aparece en 0,18 s. Con "estilo":"clasico": grupos de 2–4 palabras en Anton, mayúsculas, 104 px, palabra que suena en amarillo con
un pequeño rebote, justo encima del margen de abajo de la plataforma. Con frases, el tiempo de cada palabra se reparte según su longitud: si una frase larga va desfasada, pártela en frases
más cortas con sus tiempos.
"subtitulos_estilo" (opcional, todo opcional; los valores por defecto son los de la marca, entre paréntesis los del estilo clasico):
  { "fuente":"Bricolage Grotesque" (Anton), "tamano":76 (104), "relleno":"#FFFFFF", "borde":0, "sombra":5, "caja":null, "resaltado":"color",
  "color_resaltado":"{{resalte}}" (#FFD400), "posicion":0.68 (apoyado en el margen de abajo) }
- "borde": contorno en px (0 = ninguno, por defecto). "sombra": desplazamiento en px de una sombra negra al 70 % (5 por defecto; 0 = ninguna).
- "caja": "#RRGGBB" pone una caja de ese color detrás del texto (entonces "borde" es el margen de la caja, 14 por defecto, y la sombra 0).
- "resaltado": "color" (la palabra que suena cambia a "color_resaltado", por defecto), "caja" (se enmarca la palabra con ese color)
  o "ninguno" (sin resaltar). "posicion": 0–1 del alto, el CENTRO del bloque; por defecto apoyado en el margen de abajo.
- "fuente": van incluidas Anton, Bricolage Grotesque (700 y 800) e IBM Plex Mono (500 y 600); otra se usa únicamente si está instalada en el ordenador.

## Marca «{{marca2}}» (TikTok) y pantalla dividida (conector 3.19.0)
Hay dos kits de marca (kit_de_marca los lista; con «marca» da el detalle de uno). El kit principal es el de siempre. {{marca2}} ({{usuario2}}, estilo de mensajes de chat) está pensado para TikTok:
Nunito 700/800/900, morado noche {{noche}}, morado vivo {{vivo}}, cian {{acento}} (solo una palabra o un detalle, nunca de fondo ni sobre lila), lila {{claro}} y tinta {{tinta}}. Nada importante en los 400 px de abajo ni en los 130 px de la derecha.
- En el guion de montar_short, ver_short y crear_short_proyecto: "marca":"burbujas". Sin "marca" sale {{marca}}, igual que antes. Con el kit burbujas, "plataforma" es "tiktok" por defecto y «estilo» no se usa.
- Subtítulos: Nunito Black de 80 px, blancos con contorno morado noche (.12 em) y sombra morada suave, la palabra que suena en cian {{acento}}, grupos de 2 a 4 palabras (hasta 24 letras, se corta en la puntuación), centrados al 33 % del alto (justo en la unión de la cámara y la pantalla), dentro de los 130 px libres de la derecha; cada grupo sube en 0,18 s.
- Estilos de "textos" con el kit burbujas (los de {{autor}}, "caja", "titulo" y "lugar", se cambian por el más cercano y la respuesta lo avisa):
  · "gancho": caja morado noche de esquinas redondeadas con el texto en Nunito Black blanco de 64 px y *la palabra clave* en cian; centrado al 24 % del alto; sale desde el fotograma 0 (da igual el "desde"), sin animación de entrada. Máximo 820 px de ancho.
  · "mensaje": bocadillo de chat lila con el piquito abajo a la izquierda, la etiqueta «Copia esto» (Nunito 800, morado vivo; "texto2" la cambia) y el texto en tinta (Nunito 700, 46 px); centrado al 60 % del alto, máximo 820 px.
  · "serie": «#01» en Nunito 800 de 44 px, cian, arriba a la izquierda (x 0,06; y 0,08), de principio a fin del short (no necesita "desde" ni "hasta").
  · "rotulo" (por defecto): como un subtítulo (Nunito Black blanco con contorno), 64 px al 20 %.
  Escribe "texto" con *asteriscos* en la palabra que quieras en cian.
- "serie":"#03" (o 3) en el guion pone el número de la serie sin escribir el rótulo.
- crear_short_proyecto con el kit burbujas: escribe "kit" en el proyecto y crea las capas como las piezas de la app (Gancho, Mensaje con Burbuja + Piquito + Etiqueta + Mensaje, Serie, subtítulos de «Subtitular pista» con Nunito 900 y el Fondo morado noche en la pista más baja V1; el vídeo sube a V2).
## Pantalla dividida ("formato":"dividida")
{ "formato":"dividida", "marca":"burbujas", "camara":"C:\\…\\camara.mp4", "pantalla":"C:\\…\\pantalla-movil.mp4", "desfase":-1.3,
  "tramos":[ { "desde":4, "hasta":22 } ], "textos":[ { "texto":"Haz esto con la *IA* hoy", "estilo":"gancho", "desde":4, "hasta":8 } ] }
- 1080×1920: la cámara arriba (recortada a 1080×640: "x", "y" y "zoom" del tramo mueven el recorte) y la grabación de pantalla del móvil abajo, ENTERA y centrada en 1080×1280, sobre el fondo morado noche del kit (en {{marca}}, su tinta). El sonido del short es el de la cámara.
- Los "desde" y "hasta" de los tramos (y de los subtítulos y rótulos) son segundos de la CÁMARA. El tiempo de la pantalla es el de la cámara + "desfase" (segundos, opcional). Si falta, se calcula por el sonido (las dos grabaciones llevan la voz y una palmada al empezar): envolvente de volumen a 100 Hz y correlación en ±30 s,
  como «Sincronizar por sonido» de la app; si no es clara, da error y pide "desfase" (si la palmada suena en el segundo 2,4 de la cámara y en el 1,1 de la pantalla: -1.3). La respuesta dice el desfase que ha usado.
- Sin "apoyo" ni "encuadre" (se ignoran con aviso). Cada tramo tiene que caber en las dos grabaciones.
- crear_short_proyecto: por tramo, una capa de vídeo de cámara (con su audio vinculado) y otra de pantalla colocadas como «Colocar como cámara» y «Colocar como pantalla» de la app y alineadas con el desfase.

## Publicación (.txt al lado del MP4)
Título de menos de 60 caracteres (máximo 100) con la promesa del short, sin clickbait falso. Descripción de 1–3 frases
(qué se ve y a qué vídeo largo pertenece) y 3–5 hashtags, con #shorts. Escribe como {{autor}}: cercano y en primera persona.

## Voz limpia y música (opcional, en el guion)
- "voz":"limpia": paso alto a 80 Hz (viento, golpes de micro), arnndn solo si hay un modelo .rnnn en herramientas/ (si no, se omite sin fallar) y afftdn; va antes de igualar a −14 LUFS.
- "musica":{ "archivo":"pista", "volumen":0.25, "fade":2 }: pista de app/musica/ (nombre o ruta). Baja sola mientras {{autor}} habla (sidechaincompress), se repite si es corta y se apaga con fundido al final. El volumen es el de la música sin voz (0,02–1).
  Si la carpeta está vacía, la respuesta lo dice: {{autor}} deja ahí pistas libres de derechos (LEEME.txt).
- crear_short_proyecto: la música va como capa de audio en A2 con el volumen a la mitad; sin ducking ni fundido (el modelo de proyectos no los tiene). La voz limpia SOLO se aplica al exportar con montar_short.

## Herramientas
- ver_short({ "guion":{…}, "tiempos":[0.5, 4, 9] }): hoja de fotogramas del resultado (segundos DEL SHORT) con las zonas
  de Shorts en rojo y los subtítulos, sin hacer el vídeo. Por defecto, el principio de cada tramo. Úsala SIEMPRE antes de montar.
- montar_short({ "guion":{…} }): H.264 (NVENC; libx264 si falla), los fps del original, AAC a −14 LUFS y transiciones de
  sonido de unos milisegundos en los cortes. Tarda más o menos lo que dura el short. Nunca pisa otro: añade _2, _3…

## Varios vídeos de origen, planos de apoyo y vídeo vertical
- Cada tramo puede traer su "video" (ruta completa) y si no lo trae usa el del guion: así un short junta, por ejemplo, la voz de un vídeo y los planos de otro.
  Los "desde"/"hasta" de un tramo son segundos de SU vídeo. "video" del guion puede faltar si todos los tramos lo traen.
- "apoyo": [{ "video":"…", "desde":12, "hasta":16, "sobre":2, "en":1.5 }] = planos de apoyo (b-roll) SOBRE LA VOZ de un tramo: "sobre" es el número del tramo
  del guion (0 = el primero), "en" los segundos dentro de ese tramo donde entra (0 por defecto) y dura hasta - desde (se corta si el tramo se acaba antes).
  Se ve el plano de apoyo y se oye la voz del tramo (el sonido del apoyo no suena). Admite "encuadre" (recorte, entero o zona), "x", "y", "zoom", "zona" y "tapar".
  Dos apoyos no pueden solaparse. Si el tramo se acorta con "silencios", "en" cuenta sobre el tramo ya acortado. Con "video" omitido usa el del guion.
  Con un .mov bruto de paisaje y la voz del final: tramos con la voz ("video":"final.mp4") y "apoyo" con los planos del bruto.
- Los "subtitulos" y los "textos" llevan por defecto el vídeo principal; con "video" en cada uno se refieren a otro. Sin "subtitulos", salen de la transcripción de cada vídeo.
- Origen VERTICAL (9:16, o 3:4): "recorte" lo llena sin deformar (con 9:16 exacto no recorta nada; con otra proporción recorta el sobrante). "entero" y "zona" lo ponen
  entero sobre el fondo desenfocado y quedan estrechos: con vertical usa "recorte". "partido" y "apilado" suponen un plano horizontal. explorar_videos marca los verticales.
- explorar_videos({ "carpeta"?, "texto"? }) lista los vídeos de BEAGU_VIDEOS_DIR (por defecto, la carpeta de vídeos de los ajustes) con duración, resolución, HDR y si ya están transcritos: úsala para saber qué rutas pasar.`,

  miniaturas: `## Miniaturas: variantes A/B/C y JPG final (crear_miniatura, exportar_miniatura)
- crear_miniatura acepta "variantes": hasta 2 listas de CAMBIOS sobre la escena (que es la A), con la forma de editar_animacion:
  "variantes":[ { "capas":[{ "capa":"TITULAR", "text":"ASÍ NO" }], "escena":{ "bg1":"#7A1F1F" } }, { "capas":[{ "capa":2, "fill":"#FFD400" }], "nuevas":[…] } ]
  En la app quedan como las variantes B y C de «Probar y comparar» (las mismas que se exportan con _B y _C). Cambia texto, color o fondo; la foto la pone {{autor}}.
- exportar_miniatura({ "nombre":"Miniatura de Claude", "tema":"ruta-penalara", "cuales":["A","B"] }) deja el JPG FINAL en una carpeta, sin abrir la app:
  1280×720, menos de 2 MB (baja la calidad sola), llamado AAAA-MM_tema_miniatura_A.jpg (_B, _C). Con "nombre" usa la última miniatura que enviaste con ese
  nombre (con sus variantes); también vale una "escena" (+ "variantes") sin haberla creado. Sin "cuales" exporta todas. Pinta con el mismo motor que ver_escena.
- Carpeta: la variable BEAGU_MINIATURAS_DIR o, por defecto, app/exportados/miniaturas/ (no se sube a git). Un archivo con el mismo nombre se sustituye.
- Foto real del vídeo: sacar_fotogramas({ "ruta":"C:\\…\\final.mp4", "n":6 }) (o "tiempos":[12.5, 80]) puntúa fotogramas por nitidez y exposición, descarta los movidos y deja PNG en app/medios/fotogramas/ más una hoja para elegir.
  Luego: crear_miniatura con { "type":"image", "src":"medios/fotogramas/video_12-5s.png", "w":700, "h":720, "quitarFondo":true }. La app carga la foto al abrir la miniatura y,
  con quitarFondo, recorta a la persona con su motor local (puede tardar unos segundos y la primera vez carga el modelo); ver_escena NO la pinta. {{autor}} la ve y la retoca en la app.
- Lo retocado a mano en la app después de enviarla NO está en el archivo, y las capas de foto sin foto salen vacías: es el diseño de Claude. Si {{autor}} ya la
  ha terminado con su foto, que use «Exportar» en la app.`,

  transcripcion: `## Transcribir con Whisper (transcribir_medio)
{{autor}} ya no tiene que pasarte la transcripción: transcribir_medio({ "ruta":"C:\\…\\final.mp4" }) la hace en su ordenador, sin internet,
con Whisper large-v3 (el modelo más preciso; la tarjeta gráfica si cabe y, si no, la CPU). Vale para vídeos y audios.
- Devuelve las frases con su segundo de inicio y fin ("[12,3–15,8] texto"), en segundos del archivo, con puntuación y tildes.
  Con "detalle":"palabras" cada frase lleva además el segundo de cada palabra ("hola@12,3").
- TARDA: más o menos lo que dura el vídeo (en la GPU, algo menos). Si no acaba en unos 40 s devuelve el avance ("Sigue
  transcribiendo… 35 %"): vuelve a llamar con los MISMOS argumentos para ver cómo va; no empieza otra. Si solo necesitas un trozo,
  pasa "desde" y "hasta": mucho más rápido. Una transcripción ya hecha se devuelve al instante: misma que la de la app (panel «Medios»), del
  MISMO archivo exacto (ruta, tamaño y fecha: si el vídeo cambia ya no vale), mismo tramo e idioma, o una guardada que cubra el tramo pedido.
- Deja guardados un .json con el tiempo de cada palabra y un .srt en app\\medios\\transcripciones\\ (la ruta sale en la respuesta).
  Es la caché que comparten la app y el conector: lo que transcribe la app lo usas tú y al revés.
- Con shorts: analizar_video, montar_short y crear_short_proyecto encuentran SOLOS la transcripción guardada del vídeo si cubre los tramos del
  guion (no hace falta pasar "transcripcion"). Si cubre solo una parte, avisan de lo que falta (transcríbelo con transcribir_medio y desde/hasta);
  si no hay ninguna, usan el .srt/.vtt/.txt con el mismo nombre. Un .json pasado en "transcripcion" solo se acepta si es de ESE vídeo.
  Si el guion no trae "subtitulos", montar_short usa esa transcripción y los subtítulos palabra a palabra salen con los tiempos EXACTOS de cada
  palabra (no repartidos por su longitud). Si la transcripción no trae el tiempo de cada palabra (un .srt), la respuesta lo avisa.
  Revísala igualmente: Whisper se equivoca con nombres propios, cifras y jerga (DaVinci…); corrige en "subtitulos" lo que haga falta.
- Subtítulos de un proyecto ya montado: subtitular_pista({ "nombre":"Short · …", "pista":"A1" }) (o editar_animacion con "subtitular_pista":"A1").
  La app (abierta) hace UNA capa «subtitulos» con los clips de esa pista: pasa a la línea de tiempo el tiempo de cada palabra de los medios
  ORIGINALES (nunca de la mezcla montada), así que siguen los cortes, los clips movidos y los que enseñan otro tramo del archivo. Las palabras fuera
  del tramo que se ve se descartan, las del borde se recortan, lo silenciado no se subtitula y una frase nunca cruza un corte. Usa las transcripciones
  guardadas y transcribe solo el trozo que falte (tarda; se ve el avance en el panel «Medios»). La capa guarda su pista ("fuente"): en la app, el
  botón «Actualizar subtítulos» de su inspector (o volver a pedirlo) la recalcula tras mover o recortar clips, conservando su estilo y las frases
  que {{autor}} corrigió a mano. Para subtitular una pista hacen falta clips de audio o vídeo con sonido en ella (mira listar_proyectos).
- "idioma": "es" por defecto; "auto" lo detecta. Si dice que Whisper no está instalado, {{autor}} tiene que ejecutar instalar-whisper.ps1
  (carpeta app de Beagu Studio; descarga unos 4 GB una sola vez).
- Los tiempos son exactos: Whisper trabaja solo sobre la voz (detector de voz Silero: los silencios no se transcriben ni se inventan frases)
  y el segundo de cada palabra sale de su alineación (DTW) y se ajusta a donde empieza y acaba la voz. Una frase empieza cuando se oye su
  primera palabra y acaba al terminar la última (+0,1 s); una pausa de 0,3 s o más separa frases y en ella no hay subtítulo.
  El .json trae además "voz": los tramos [desde, hasta] con voz del archivo.
- Para subtítulos en una animación: UNA sola capa {"type":"subtitulos","cues":[…]} (sección capas). Pasa en "cues" las "frases" del .json
  restando el "desde" del tramo si no empieza en 0; los tiempos de "cues" van desde el principio de la capa. Nunca una capa por palabra.
- En la app, el botón «Transcribir» de los vídeos y audios del panel «Medios» hace lo mismo y crea UNA capa «Subtítulos» en la línea de tiempo
  (la lista de frases se edita en el inspector, con «Ajustar a la voz»). La transcripción queda además como recurso colgado de su medio en ese
  panel (se arrastra a la línea de tiempo sin volver a transcribir), y clic derecho en la cabecera de una pista de audio → «Subtitular pista».
- Borrador rápido: transcribir_medio({ "ruta":"…", "modelo":"rapido" }) usa el modelo turbo (varias veces más rápido, algo menos fino) para
  elegir qué contar; si no está instalado, avisa de cómo instalarlo y usa el normal. Luego transcribe SIN "modelo" solo el tramo elegido (desde/hasta).
- Vocabulario propio: herramientas\\whisper\\vocabulario.txt (copia servidor\\vocabulario.ejemplo.txt): un nombre por línea (tu nombre, el de un sitio…) como pista
  para Whisper y líneas «mal => bien» (christy => {{autor}}) que se corrigen después. Si cambia, las transcripciones nuevas se rehacen.
- buscar_en_transcripciones({ "texto":"rodilla", "max":30 }): busca (sin importar mayúsculas ni tildes) en todas las guardadas (app\\medios\\transcripciones y
  las carpetas de BEAGU_TRANSCRIPCIONES_DIR, separadas por «;»; .json, .srt, .vtt, .sbv y .txt) y da vídeo, minuto y la frase con su contexto.
  Sirve para reciclar tramos, hacer callbacks o saber en qué vídeo dijo algo. Los .sbv de YouTube también valen como transcripción junto al vídeo.`,

  youtube: `## Publicar el vídeo largo en YouTube (guardar_publicacion, guardar_srt)
Parte de la transcripción del vídeo final (transcribir_medio con "detalle":"palabras" si quieres los segundos exactos).
- Capítulos: lee la transcripción y corta donde cambia de tema (una pregunta nueva, "pasamos a…", un lugar nuevo, un cambio de ritmo). Un capítulo
  cada 1–4 min, no más de unos 12; el título es lo que se verá ("Subida al mirador", no "Parte 2"). Empieza el primero en 0:00, ninguno dura
  menos de 10 s y salen de los segundos de las frases ("[723,4–730,1]"). Con un mapa de cambios de plano, mejor cortar en un plano nuevo.
- Títulos: 3 opciones de 60 caracteres como máximo, con lo que busca el que ve (lugar, reto, resultado) al principio y sin mayúsculas gritando.
- Descripción: gancho de 2 líneas, lo que se ve, enlaces fijos de {{autor}} y hasta 3 hashtags (#senderismo…). Los capítulos van dentro (si no, se añaden al final).
- Etiquetas: de 8 a 15, de lo concreto a lo general (500 caracteres en total). Comentario fijado: una pregunta que invite a responder.
guardar_publicacion({ "ruta":"C:\\\\…\\\\final.mp4", "duracion":1260, "capitulos":[{ "tiempo":"0:00", "titulo":"Intro" }, { "tiempo":"1:45", "titulo":"…" }, …],
  "titulos":["…","…","…"], "descripcion":"…", "hashtags":["senderismo"], "etiquetas":["senderismo",…], "comentario_fijado":"…" })
comprueba las reglas (si algo falla no guarda y lista los errores) y deja final_publicacion.txt junto al vídeo, o en "carpeta".
- Subtítulos: guardar_srt({ "ruta":"C:\\\\…\\\\final.mp4" }) exporta final.es.srt desde la transcripción guardada (42 caracteres por línea, 2 líneas, de 1 a 7 s) y
  lista los subtítulos numerados (hasta 150; si son más, pide un tramo con "desde"/"hasta"). Para traducir, vuelve a llamar con "idioma":"en" y
  "traducciones": un texto por subtítulo, en orden (o [{ "n":3, "texto":"…" }]): conserva los tiempos del original, reparte lo que no cabe en 2 líneas y
  deja final.en.srt. Tradúcelo con naturalidad, no palabra por palabra; nombres propios sin traducir.`,
};
GUIDE.todo = ['resumen', 'escena', 'capas', 'timeline', 'estilo', 'biblioteca', 'editar', 'miniaturas', 'shorts', 'transcripcion', 'youtube'].map(k => GUIDE[k]).join('\n\n');
const GUIDE_SECTIONS = Object.keys(GUIDE);

const CARPETA_SCHEMA = (donde) => ({ type: 'string', description: `Opcional: carpeta de «${donde}» donde se guarda (p. ej. «Shorts · Mirador»); si no existe, se crea. Sin ella se queda donde estaba (o en «Sin carpeta» si es nuevo; los shorts, en «Shorts · <tema>» si hay un vídeo activo). Hasta 40 caracteres.` });
const SCENE_SCHEMA = (motion) => ({
  type: 'object',
  description: motion
    ? 'Escena 1920×1080 (o vertical con "aspect":"9:16", 1080×1920): { aspect, bg, dim, dur, file, layers: [...] }. Capas text, shape, sticker, image, subtitulos, video y audio (archivos de app/medios, con la lista "media"), la macro timeline y elementos de la biblioteca ({"type":"elemento","nombre":…}). Llama a guia_beagu_studio para ver todos los campos.'
    : 'Escena 1280×720: { bgType: "color"|"gradient", bg1, bg2, bgAngle, file, layers: [...] }. Capas text, shape, sticker, image y elementos de la biblioteca. Llama a guia_beagu_studio para ver todos los campos.',
  properties: { layers: { type: 'array', items: { type: 'object' } }, ...(motion ? { media: { type: 'array', items: { type: 'object' }, description: 'Vídeos y audios de app/medios que usan las capas video y audio: [{ "id":"final", "kind":"video", "file":"medios/final.mp4", "w":1920, "h":1080, "dur":600 }]. Se pueden omitir si la capa lleva "src":"medios/archivo.mp4".' } } : {}) },
  required: ['layers'],
});
const VIDEO_CARPETA = { type: 'string', description: 'Carpeta del vídeo en el canal («2026-02 Ruta al mirador», parte del nombre o la ruta). Sin ella se usa el vídeo activo de carpeta_video; sin ninguno, los shorts van a Canal\\Shorts. Si no existe la carpeta del canal, se guarda como siempre.' };
const TOOLS = [
  { name: 'guia_beagu_studio', description: 'Guía de Beagu Studio. Sin «seccion» devuelve un resumen corto (herramientas, lo básico y un ejemplo) y los elementos de la biblioteca; llámala así al empezar. Pide luego solo la sección que necesites: escena, capas, timeline, estilo, biblioteca, editar, miniaturas (variantes y JPG final), shorts (sacar un short del vídeo final, quitando silencios) o todo.', inputSchema: { type: 'object', properties: { seccion: { type: 'string', enum: GUIDE_SECTIONS, description: 'Por defecto, resumen.' } } } },
  { name: 'crear_animacion', description: 'Crea una animación de motion graphics (1920×1080) dentro de Beagu Studio, en el ordenador de {{autor}}. Se guarda sola en «Mis animaciones» (Motion · Lienzo libre) para que {{autor}} la retoque y la exporte a DaVinci. Para líneas de tiempo con horas usa la capa macro {"type":"timeline", "points":[{"time":"10:30","label":"…"}, …]}; para un grupo de la biblioteca, {"type":"elemento","nombre":"…"}. La línea de tiempo tiene pistas (V1 abajo, V2…): cada capa va en la suya, o en la que indiques con "pista":"V2" (ver guia_beagu_studio, sección capas).', inputSchema: { type: 'object', properties: { nombre: { type: 'string', description: 'Nombre corto del proyecto, p. ej. «Línea de tiempo de la ruta»' }, escena: SCENE_SCHEMA(true), carpeta: CARPETA_SCHEMA('Mis animaciones') }, required: ['nombre', 'escena'] } },
  { name: 'crear_miniatura', description: 'Crea una miniatura de YouTube (1280×720) en Beagu Studio, en el ordenador de {{autor}}. Usa capas "image" como huecos donde {{autor}} arrastrará sus fotos, o con «src» "medios/fotogramas/…png" (de sacar_fotogramas) para ponerle ya una foto del vídeo; con «quitarFondo»:true la app recorta el fondo al abrirla.', inputSchema: { type: 'object', properties: { nombre: { type: 'string' }, escena: SCENE_SCHEMA(false), variantes: { type: 'array', maxItems: 2, items: { type: 'object' }, description: 'Solo miniaturas (B y C): hasta 2 variantes, cada una con los CAMBIOS sobre la escena (que es la A), igual que editar_animacion: { "escena":{ "bg1":"#7A1F1F" }, "capas":[{ "capa":"TITULAR", "text":"ASÍ NO" }, { "capa":2, "fill":"#FFD400" }], "nuevas":[…capas] } (los campos de la escena, como bg1, también valen sueltos). En la app quedan como las variantes B y C de «Probar y comparar».' }, carpeta: CARPETA_SCHEMA('Mis miniaturas') }, required: ['nombre', 'escena'] } },
  { name: 'exportar_miniatura', description: 'Deja el JPG FINAL de una miniatura (1280×720, menos de 2 MB; baja la calidad si hace falta) en una carpeta del ordenador, sin que {{autor}} abra la app: pinta con el mismo motor que ver_escena y lo llama AAAA-MM_tema_miniatura_A.jpg. Con variantes (crear_miniatura) exporta también _B y _C. Pásale el «nombre» de una miniatura que creaste con crear_miniatura (la última enviada) o una «escena» (con «variantes»). Carpeta: BEAGU_MINIATURAS_DIR o, por defecto, app/exportados/miniaturas/. Las capas de foto sin foto salen vacías.', inputSchema: { type: 'object', properties: {
    nombre: { type: 'string', description: 'Miniatura de Claude ya enviada (el mismo nombre de crear_miniatura). Sirve también de tema del archivo.' },
    escena: SCENE_SCHEMA(false),
    variantes: { type: 'array', maxItems: 2, items: { type: 'object' }, description: 'Con «escena»: los cambios de B y C (ver crear_miniatura). Con «nombre» se usan las que se enviaron.' },
    cuales: { type: 'array', items: { type: 'string', enum: ['A', 'B', 'C'] }, description: 'Qué variantes exportar. Por defecto todas.' },
    tema: { type: 'string', description: 'Tema del nombre del archivo (AAAA-MM_tema_miniatura_A.jpg). Por defecto el nombre de la miniatura.' },
  } } },
  { name: 'editar_animacion', description: 'Cambia solo lo indicado de una animación (o miniatura), también las que {{autor}} hizo a mano (la app guarda antes una copia de seguridad; léelas antes con leer_proyecto), sin reenviar la escena entera: campos de la escena, cambios en capas (por su nombre o su número; mira sus capas con listar_proyectos), quitar capas o añadir nuevas. Lo demás, incluido lo que {{autor}} haya retocado a mano, no cambia. Ver guia_beagu_studio({"seccion":"editar"}).', inputSchema: { type: 'object', properties: {
    nombre: { type: 'string', description: 'Nombre exacto del proyecto.' },
    tipo: { type: 'string', enum: ['animacion', 'miniatura'], description: 'Por defecto animación.' },
    escena: { type: 'object', description: 'Campos de la escena que cambian, p. ej. { "dur": 8, "bg": "lago" }.' },
    capas: { type: 'array', items: { type: 'object' }, description: 'Cambios por capa: { "capa": <nombre o número>, ...campos } o { "capa": …, "eliminar": true }.' },
    nuevas: { type: 'array', items: { type: 'object' }, description: 'Capas nuevas que se añaden delante del todo.' },
    media: { type: 'array', items: { type: 'object' }, description: 'Medios nuevos (vídeos y audios de app/medios) para capas video/audio nuevas o cambiadas: [{ "id", "kind", "file":"medios/…" }].' },
    subtitular_pista: { type: 'string', description: 'Pista de la que sacar los subtítulos: «A1», «A2»… Ver subtitular_pista (herramienta aparte, con el mismo efecto).' },
    idioma: { type: 'string', description: 'Solo con subtitular_pista: idioma hablado ("es" por defecto).' },
  }, required: ['nombre'] } },
  { name: 'subtitular_pista', description: 'Subtítulos de una pista del montaje en una animación creada por Claude (p. ej. un short hecho con crear_short_proyecto y retocado por {{autor}}): UNA capa «subtitulos» con la palabra que suena resaltada, con los tiempos pasados desde los medios ORIGINALES a los cortes del montaje (clips recortados, movidos, con otro tramo del archivo), sin frases que crucen un corte y sin subtitular lo silenciado. Usa las transcripciones guardadas de cada medio (las mismas que el panel «Medios» y transcribir_medio) y transcribe solo el trozo que falte. La capa recuerda su pista: en la app, «Actualizar subtítulos» la recalcula. Se hace cuando la app está abierta. Ver guia_beagu_studio({"seccion":"transcripcion"}).', inputSchema: { type: 'object', properties: {
    nombre: { type: 'string', description: 'Nombre exacto del proyecto (animación creada por Claude).' },
    pista: { type: 'string', description: 'Pista con el audio a subtitular: «A1» (la habitual), «A2»… Mírala con listar_proyectos (cada capa lleva [su pista]).' },
    idioma: { type: 'string', description: 'Idioma hablado ("es" por defecto).' },
  }, required: ['nombre', 'pista'] } },
  { name: 'crear_elemento', description: 'Guarda en la biblioteca de Beagu Studio un elemento reutilizable que la app no tiene: una FORMA (dibujo de trazos SVG en UNA sola capa, que se puede dibujar trazo a trazo con "inAnim":"draw": subrayados, círculos a mano, flechas…), un ICONO nuevo (trazos SVG, se usa como icono de sticker) o un GRUPO de capas distintas (se inserta desde los menús o con {"type":"elemento"} en una escena). Nunca imites un dibujo con muchas capas pequeñas: crea una forma. Queda guardado para siempre y {{autor}} lo puede usar a mano desde la app. Mismo nombre = lo sustituye. Mira el formato en guia_beagu_studio.', inputSchema: { type: 'object', properties: {
    tipo: { type: 'string', enum: ['forma', 'icono', 'grupo'] },
    nombre: { type: 'string', description: 'Nombre visible, p. ej. «Tienda de campaña». El id es el nombre en minúsculas con guiones.' },
    descripcion: { type: 'string', description: 'Para qué sirve (se ve en la app al pasar el ratón).' },
    forma: { type: 'object', description: 'Solo tipo forma: { viewBox: "0 0 400 60", trazos: [{ d, relleno?, grosor?, ahusado? }] }; ahusado = {inicio, fin} o lista de grosores [0.9, 2, 4.6, 0]; los trazos se dibujan en este orden.' },
    icono: { type: 'object', description: 'Solo tipo icono: { viewBox: "0 0 24 24", trazos: [{ d, relleno?, grosor? }] }' },
    capas: { type: 'array', items: { type: 'object' }, description: 'Solo tipo grupo: capas text/shape/sticker/image en coordenadas 1920×1080, tiempos desde 0.' },
    para: { type: 'string', enum: ['animacion', 'miniatura', 'ambos'], description: 'Solo tipo grupo: dónde se puede usar (por defecto ambos).' },
    lienzo: { type: 'string', enum: ['9:16', '1:1', '4:5'], description: 'Solo tipo grupo: si las capas se diseñaron en un lienzo que no es 1920×1080 (9:16 = 1080×1920, 1:1 = 1080×1080, 4:5 = 1080×1350). En una escena de ese formato el grupo queda a su tamaño; en otro se ajusta.' },
    campos: { type: 'array', items: { type: 'object' }, description: 'Solo tipo grupo: campos editables [{ id, etiqueta, tipo: "texto"|"imagen"|"color", capa: nombre de una capa del grupo (o lista), prop?, valor?, inicial? }]. Al insertar el grupo en la app sale un formulario; en una escena se usa {"type":"elemento","nombre":…,"campos":{id: valor}}.' },
    ancla: { type: 'object', description: 'Solo tipo grupo: {x, y} punto del grupo que se coloca en la x, y del elemento (por defecto, el centro de sus capas).' },
  }, required: ['tipo', 'nombre'] } },
  { name: 'ver_escena', description: 'Devuelve una IMAGEN de una escena (o de un elemento de la biblioteca) pintada con el motor de Beagu Studio, en varios instantes: una hoja de fotogramas con el segundo en la esquina. Úsala para comprobar el resultado antes de crear la animación definitiva o después de crear una forma o un icono. No guarda nada.', inputSchema: { type: 'object', properties: {
    tipo: { type: 'string', enum: ['animacion', 'miniatura'], description: 'Por defecto animación.' },
    escena: { type: 'object', description: 'La misma escena que pasarías a crear_animacion o crear_miniatura.' },
    tiempos: { type: 'array', items: { type: 'number' }, description: 'Segundos que quieres ver (hasta 8). Por defecto 0,5 · 1,5 · 3 y el final.' },
    elemento: { type: 'string', description: 'En lugar de una escena: id de un elemento de la biblioteca para verlo solo (una forma se ve dibujándose).' },
  } } },
  { name: 'listar_proyectos', description: 'Lista las animaciones y miniaturas que hay en Beagu Studio (según la última vez que la app estuvo abierta), cuáles creó Claude y, de esas, sus capas (número, tipo, nombre y tiempos) para editarlas.', inputSchema: { type: 'object', properties: {} } },
  { name: 'leer_proyecto', description: 'Lee CUALQUIER proyecto de Beagu Studio, también los que hizo {{autor}} a mano: devuelve sus capas (número, tipo, nombre, tiempos) y el documento compacto, de la última copia de seguridad automática (app/copias/, se hace unos minutos después de cada cambio). Con «capa» devuelve solo esa capa entera. Después puedes cambiarlo con editar_animacion.', inputSchema: { type: 'object', properties: {
    nombre: { type: 'string', description: 'Nombre del proyecto (sin importar mayúsculas ni tildes; vale una parte si es única).' },
    tipo: { type: 'string', enum: ['animacion', 'miniatura'], description: 'Si hay una animación y una miniatura con ese nombre; por defecto busca en las dos y gana la animación.' },
    capa: { type: ['string', 'number'], description: 'Una capa por su nombre o su número: devuelve solo esa, completa.' },
  }, required: ['nombre'] } },
  { name: 'ver_proyecto', description: 'IMAGEN de cualquier proyecto de Beagu Studio (también los de {{autor}}), pintada con el motor de la app a partir de la última copia de seguridad: una hoja de fotogramas en los segundos pedidos. Las fotos y vídeos cargados no salen (viven en el navegador).', inputSchema: { type: 'object', properties: {
    nombre: { type: 'string', description: 'Nombre del proyecto.' },
    tipo: { type: 'string', enum: ['animacion', 'miniatura'], description: 'Por defecto busca en las dos.' },
    tiempos: { type: 'array', items: { type: 'number' }, description: 'Segundos de la animación (hasta 8). Por defecto, cuatro repartidos.' },
  }, required: ['nombre'] } },
  { name: 'explorar_videos', description: 'Lista los vídeos de las carpetas configuradas (BEAGU_VIDEOS_DIR; por defecto, la carpeta de vídeos de los ajustes) con duración, resolución (VERTICAL si lo es), fecha, HDR, sonido y si ya están transcritos. Solo lee. Úsala para saber qué rutas pasar a analizar_video, montar_short o transcribir_medio sin que {{autor}} las teclee.', inputSchema: { type: 'object', properties: {
    carpeta: { type: 'string', description: 'Una subcarpeta de las permitidas. Por defecto, todas.' },
    texto: { type: 'string', description: 'Solo los que lleven este texto en la ruta (sin importar mayúsculas ni tildes).' },
    limite: { type: 'number', description: 'Cuántos como máximo, de más nuevos a más viejos (por defecto 60, máximo 200).' },
    profundidad: { type: 'number', description: 'Niveles de subcarpetas (por defecto 4).' },
  } } },
  { name: 'ordenar_carpetas', description: 'Ordena animaciones y miniaturas de Beagu Studio en carpetas de «Mis animaciones» / «Mis miniaturas» (por su nombre exacto, también las hechas a mano). Solo cambia la carpeta: nunca el contenido ni la fecha. Mira antes los nombres y las carpetas actuales con listar_proyectos, propón el reparto a {{autor}} y mándalo de una vez. "carpeta":"" las deja en «Sin carpeta».', inputSchema: { type: 'object', properties: { asignar: { type: 'array', items: { type: 'object', properties: { nombre: { type: 'string', description: 'Nombre exacto del proyecto.' }, carpeta: { type: 'string', description: 'Carpeta (hasta 40 caracteres; se crea sola). "" = sin carpeta.' }, tipo: { type: 'string', enum: ['animacion', 'miniatura'], description: 'Por defecto animación.' } }, required: ['nombre', 'carpeta'] } } }, required: ['asignar'] } },
  { name: 'borrar_proyecto', description: 'Borra de Beagu Studio una animación o miniatura creada por Claude (por su nombre exacto). Los proyectos hechos a mano no se tocan. Se borra en cuanto la app está abierta.', inputSchema: { type: 'object', properties: { nombre: { type: 'string' }, tipo: { type: 'string', enum: ['animacion', 'miniatura'], description: 'Por defecto animación.' } }, required: ['nombre'] } },
  { name: 'listar_elementos', description: 'Lista los elementos de la biblioteca de Beagu Studio (formas, iconos y grupos) con su id y cómo usarlos en una escena.', inputSchema: { type: 'object', properties: {} } },
  { name: 'analizar_video', description: 'Primer paso para sacar un short: lee un vídeo del ordenador de {{autor}} con ffmpeg y devuelve sus datos (duración, fps, resolución, sonido), los cambios de plano del tramo, una IMAGEN con fotogramas (el segundo del vídeo en la esquina) y la transcripción si hay un .srt/.vtt/.txt con el mismo nombre al lado. Sin tramo da una vista general. Ver guia_beagu_studio({"seccion":"shorts"}).', inputSchema: { type: 'object', properties: {
    ruta: { type: 'string', description: 'Ruta completa del vídeo, p. ej. D:\\Videos\\final.mp4' },
    desde: { type: 'number', description: 'Segundo del vídeo donde empieza el tramo que quieres ver plano a plano.' },
    hasta: { type: 'number', description: 'Segundo donde acaba el tramo.' },
    tiempos: { type: 'array', items: { type: 'number' }, description: 'En vez de un tramo: segundos concretos (hasta 12) en grande y con una cuadrícula al 10 % para medir una zona.' },
    transcripcion: { type: 'string', description: 'Ruta de la transcripción si no está junto al vídeo con el mismo nombre.' },
    gpx: { type: 'string', description: 'Ruta del .gpx/.tcx del reloj: se comparan las cifras que dices (km, desnivel, horas) con las suyas y salen en datos_que_no_cuadran. Sin él se busca uno junto al vídeo o en «Registro de la ruta».' },
    huso: { type: 'number', description: 'Horas de diferencia con UTC del reloj del móvil que puso el nombre del clip (2 = UTC+2, por defecto).' },
    sujeto: { type: 'boolean', description: 'false: no detectar al sujeto de cada plano (por defecto sí, si hay Python con OpenCV).' },
  }, required: ['ruta'] } },
  { name: 'transcribir_medio', description: 'Transcribe con Whisper (en el ordenador de {{autor}}, sin internet, modelo large-v3) un vídeo o audio: devuelve las frases con su segundo de inicio y fin, y deja guardado un .json con el tiempo de cada palabra y un .srt. Tarda más o menos lo que dura el vídeo: si no acaba en unos segundos devuelve el avance y se vuelve a llamar con los mismos argumentos. Úsala para elegir cortes y subtítulos sin pedirle la transcripción a {{autor}}. Ver guia_beagu_studio({"seccion":"transcripcion"}).', inputSchema: { type: 'object', properties: {
    ruta: { type: 'string', description: 'Ruta completa del vídeo o audio, p. ej. D:\\Videos\\final.mp4' },
    desde: { type: 'number', description: 'Segundo donde empieza el tramo a transcribir (por defecto, el principio). Transcribir solo un tramo es mucho más rápido.' },
    hasta: { type: 'number', description: 'Segundo donde acaba el tramo (por defecto, el final).' },
    idioma: { type: 'string', description: 'Código del idioma hablado ("es" por defecto; "auto" lo detecta).' },
    detalle: { type: 'string', enum: ['frases', 'palabras'], description: 'Con "palabras" cada frase lleva el segundo de cada palabra. Por defecto, solo frases.' },
    gpx: { type: 'string', description: 'Ruta del .gpx/.tcx del reloj: se comparan las cifras que dices (km, desnivel, horas) con las suyas y salen en datos_que_no_cuadran. Sin él se busca uno junto al vídeo o en «Registro de la ruta».' },
    huso: { type: 'number', description: 'Horas de diferencia con UTC del reloj del móvil que puso el nombre del clip (2 = UTC+2, por defecto).' },
    modelo: { type: 'string', enum: ['rapido'], description: '"rapido": borrador con el modelo turbo (varias veces más rápido) para elegir qué contar; si no está instalado avisa de cómo y usa el normal. Sin esto, el modelo normal (el más preciso).' },
  }, required: ['ruta'] } },
  { name: 'buscar_en_transcripciones', description: 'Busca una palabra o frase (sin importar mayúsculas ni tildes) en TODAS las transcripciones guardadas (app/medios/transcripciones y las carpetas de BEAGU_TRANSCRIPCIONES_DIR; .json, .srt, .vtt, .sbv, .txt) y devuelve el vídeo, el minuto y la frase con la anterior y la siguiente. Para reciclar tramos, hacer callbacks o saber en qué vídeo dijo {{autor}} algo. Ver guia_beagu_studio({"seccion":"transcripcion"}).', inputSchema: { type: 'object', properties: {
    texto: { type: 'string', description: 'Lo que buscar, p. ej. "rodilla" o "me llamo {{autor}}".' },
    max: { type: 'number', description: 'Máximo de coincidencias a mostrar (30 por defecto, hasta 100).' },
  }, required: ['texto'] } },
  { name: 'guardar_publicacion', description: 'Guarda el paquete de publicación del vídeo largo en un .txt junto al vídeo (o en «carpeta») tras comprobar las reglas de YouTube: capítulos (empiezan en 0:00, al menos 3, de 10 s como mínimo), 3 títulos de 60 caracteres como máximo, descripción con hasta 3 hashtags, etiquetas (500 caracteres) y comentario fijado. Tú redactas los textos a partir de la transcripción; si algo no cumple, no guarda y lista los errores. Ver guia_beagu_studio({"seccion":"youtube"}).', inputSchema: { type: 'object', properties: {
    ruta: { type: 'string', description: 'Ruta del vídeo final; el .txt se deja a su lado como <nombre>_publicacion.txt.' },
    carpeta: { type: 'string', description: 'Carpeta donde guardarlo, en vez de junto al vídeo.' },
    nombre: { type: 'string', description: 'Nombre del archivo (sin extensión); por defecto el del vídeo.' },
    duracion: { type: 'number', description: 'Duración del vídeo en segundos: sirve para comprobar que el último capítulo dura 10 s o más.' },
    capitulos: { type: 'array', items: { type: 'object', properties: { tiempo: { type: ['string', 'number'], description: '"m:ss", "h:mm:ss" o segundos. El primero, 0:00.' }, titulo: { type: 'string' } }, required: ['tiempo', 'titulo'] }, description: 'Al menos 3, en orden, de 10 s como mínimo cada uno.' },
    titulos: { type: 'array', items: { type: 'string' }, description: 'Exactamente 3 opciones de título, de 60 caracteres como máximo.' },
    descripcion: { type: 'string', description: 'Gancho, enlaces fijos y hasta 3 hashtags. Si no trae los capítulos, se añaden al final.' },
    hashtags: { type: 'array', items: { type: 'string' }, description: 'Hashtags (sin # o con él); entran en la cuenta de 3 junto a los de la descripción.' },
    etiquetas: { type: 'array', items: { type: 'string' }, description: 'Etiquetas de YouTube (500 caracteres en total).' },
    comentario_fijado: { type: 'string', description: 'Comentario para fijar bajo el vídeo.' },
  }, required: ['capitulos', 'titulos', 'descripcion'] } },
  { name: 'guardar_srt', description: 'Exporta un .srt para YouTube (42 caracteres por línea, 2 líneas como máximo, de 1 a 7 s por subtítulo) desde la transcripción guardada del vídeo, junto a él o en «carpeta» (<nombre>.<idioma>.srt). Sin «traducciones» deja el original y lista los subtítulos numerados; con «idioma» y «traducciones» (las que redactes tú, una por subtítulo) deja el .srt traducido conservando los tiempos. Ver guia_beagu_studio({"seccion":"youtube"}).', inputSchema: { type: 'object', properties: {
    ruta: { type: 'string', description: 'Ruta del vídeo (su transcripción guardada se usa sola).' },
    transcripcion: { type: 'string', description: 'Ruta de la transcripción si no está guardada ni junto al vídeo.' },
    carpeta: { type: 'string', description: 'Carpeta donde guardarlo, en vez de junto al vídeo.' },
    nombre: { type: 'string', description: 'Nombre del archivo (sin extensión); por defecto el del vídeo.' },
    idioma: { type: 'string', description: 'Código del idioma del .srt: "es" por defecto; con traducciones, el de la traducción ("en", "ro", "pt").' },
    desde: { type: 'number', description: 'Segundo donde empieza el tramo a exportar (por defecto, el principio).' },
    hasta: { type: 'number', description: 'Segundo donde acaba el tramo (por defecto, el final).' },
    traducciones: { type: 'array', items: { type: ['string', 'object'] }, description: 'Un texto por subtítulo, en orden, o [{ n, texto }]. Los tiempos son los del original.' },
  }, required: ['ruta'] } },
  { name: 'ver_short', description: 'IMAGEN de cómo quedará un short (guion de montar_short) en los instantes pedidos: el encuadre de cada tramo, los subtítulos y, en rojo, lo que tapa la interfaz de Shorts. No hace el vídeo. Úsala siempre antes de montar_short para comprobar que no se corta texto ni nada queda tapado.', inputSchema: { type: 'object', properties: {
    guion: { type: 'object', description: '{ video, nombre, plataforma?: "youtube"|"tiktok"|"instagram", tramos: [{ video?, desde, hasta, encuadre: "recorte"|"partido"|"apilado"|"zona"|"entero", x?, y?, zoom?, zona?: [x,y,w,h], tapar?, silencios?, seguir? }], apoyo?: [{ video?, desde, hasta, sobre, en?, encuadre?, x?, y?, zoom? }] (b-roll sobre la voz del tramo «sobre»), silencios?: true | { minimo: 0.35, margen: 0.08 } (salta las pausas), tomas?: "limpias" (quita tomas falsas), ritmo?: "dinamico" (zoom 100 %/112 % en cada salto), textos?, subtitulos?, subtitulos_estilo?, publicacion }' },
    tiempos: { type: 'array', items: { type: 'number' }, description: 'Segundos DEL SHORT (hasta 12). Por defecto, el principio de cada tramo.' },
  }, required: ['guion'] } },
  { name: 'montar_short', description: 'Hace el short: MP4 vertical 1080×1920 en H.264 con los tramos del guion encuadrados, subtítulos palabra a palabra, sonido AAC a −14 LUFS, y un .txt con el título, la descripción y los hashtags. Lo guarda en Vídeos\\Shorts\\AAAA-MM-DD_nombre.mp4, listo para que {{autor}} lo suba a YouTube. Devuelve fotogramas del resultado para revisarlo. Máximo 3 minutos. Con "marca":"burbujas" en el guion usa el kit de TikTok (Nunito, morado noche y cian; rótulos "gancho", "mensaje" y "serie", y "serie":"#03") y, con "formato":"dividida" más «camara» y «pantalla» (y «desfase», o se calcula por el sonido), saca la cámara arriba y la grabación de pantalla del móvil abajo (sección shorts de la guía).', inputSchema: { type: 'object', properties: {
    guion: { type: 'object', description: '{ video, nombre, plataforma?: "youtube"|"tiktok"|"instagram", tramos: [{ video?, desde, hasta, encuadre, x?, zona?, tapar?, silencios?, seguir? }], apoyo?: [{ video?, desde, hasta, sobre, en?, encuadre?, x?, y?, zoom? }], silencios?: true | { minimo: 0.35, margen: 0.08 }, tomas?: "limpias" (quita tomas falsas), ritmo?: "dinamico", voz?: "limpia", musica?: { archivo, volumen?, fade? }, textos?: [{ texto, desde, hasta, x?, y?, estilo?, tamano?, alinear?, borde?, caja? }], subtitulos?: [{ desde, hasta, texto }] | false, subtitulos_estilo?: { fuente, tamano, relleno, borde, sombra, caja, resaltado, color_resaltado, posicion }, publicacion: { titulo, descripcion, hashtags } }. Tiempos en segundos del vídeo original. El origen puede ser vertical 9:16 y cada tramo/apoyo puede venir de otro vídeo (ver guía, sección shorts).' },
    revision: { type: 'string', enum: ['completa', 'minima'], description: 'completa (por defecto): hoja de fotogramas; minima: solo 2 fotogramas.' },
  }, required: ['guion'] } },
  { name: 'crear_short_proyecto', description: 'Como montar_short (mismo guion), pero en vez de un MP4 deja un PROYECTO editable 9:16 en Beagu Studio para que {{autor}} lo retoque a mano: un clip de vídeo por tramo con su audio vinculado, el encuadre en cada clip, los rótulos como textos, los subtítulos en una capa y el volumen ya igualado. Úsala cuando {{autor}} quiera retocar el short; para una exportación rápida sin retoques, montar_short. Prepara antes un vídeo H.264 en app/medios (copia o recodificado) y devuelve su ruta y las pistas. Con "marca":"burbujas" crea además las piezas del kit Burbujas como las crea la app (gancho, mensaje, serie, subtítulos y fondo morado noche, con «kit» en el proyecto) y, con "formato":"dividida", las dos capas de vídeo colocadas como cámara y pantalla y alineadas.', inputSchema: { type: 'object', properties: {
    guion: { type: 'object', description: 'El mismo guion que montar_short: { video, nombre, plataforma?, tramos: [{ desde, hasta, encuadre, x?, y?, zoom?, zona?, tapar?, silencios?, seguir? }], silencios?, ritmo?, textos?, subtitulos?, subtitulos_estilo?, publicacion?, voz?: "limpia", musica?: { archivo, volumen?, fade? } }. Con silencios, cada subtramo es un clip con su audio vinculado. Tiempos en segundos del vídeo original.' },
    nombre: { type: 'string', description: 'Nombre del proyecto en la app. Por defecto «Short · » y el nombre del guion; el mismo nombre sustituye al que ya creó Claude.' },
    carpeta: CARPETA_SCHEMA('Mis animaciones'),
  }, required: ['guion'] } },
  { name: 'sacar_fotogramas', description: 'Saca de un vídeo los mejores fotogramas para una miniatura: puntúa por nitidez y exposición (con "momento":"llegada"|"cima"|"esfuerzo" o "cue" busca en la transcripción dónde pasa y prefiere los que tienen la cara visible), descarta los movidos o quemados, devuelve una hoja pequeña y los deja como PNG en app/medios/fotogramas/. Luego ponlos como foto real con crear_miniatura (capa image con «src» "medios/fotogramas/…png", y «quitarFondo»:true para recortar a la persona al abrir la miniatura en la app).', inputSchema: { type: 'object', properties: {
    ruta: { type: 'string', description: 'Ruta completa del vídeo.' },
    n: { type: 'number', description: 'Cuántos fotogramas (1–24, por defecto 6), repartidos por todo el vídeo.' },
    tiempos: { type: 'array', items: { type: 'number' }, description: 'En vez de n: segundos concretos del vídeo; de cada uno se elige el más nítido en ±0,2 s.' },
    momento: { type: 'string', enum: ['llegada', 'cima', 'esfuerzo'], description: 'En vez de repartirlos: los instantes salen de la transcripción guardada (llegada: «estamos llegando»; cima; esfuerzo: «uf», «qué cuesta», «ascenso») y se elige el más nítido CON CARA cerca de cada uno. «n» = cuántos (3 por defecto).' },
    cue: { type: ['string', 'array'], items: { type: 'string' }, description: 'Frase o palabras que dices («mirad», «la cima», ["estamos llegando"]): se buscan en la transcripción y se saca el mejor fotograma con cara de cada una. Se puede combinar con «momento».' },
    desde: { type: 'number', description: 'Con momento/cue: solo a partir de este segundo.' },
    hasta: { type: 'number', description: 'Con momento/cue: solo hasta este segundo.' },
    caras: { type: 'boolean', description: 'false: con momento/cue, no usar el detector de caras (solo nitidez y exposición).' },
  }, required: ['ruta'] } },
  { name: 'leer_gpx', description: 'Lee una ruta GPS (.gpx o .tcx del reloj, Wikiloc, Komoot…) y devuelve sus datos sin los miles de puntos: distancia, desnivel positivo y negativo, altitud mínima y máxima, duración y tiempo en movimiento, ritmo y frecuencia cardíaca si viene. Sirve para descripciones y ganchos («9,4 km, +350 m»). Para animarla: capa {"type":"ruta","gpx":"…"} en crear_animacion.', inputSchema: { type: 'object', properties: { ruta: { type: 'string', description: 'Ruta completa del .gpx o .tcx.' } }, required: ['ruta'] } },
  { name: 'borrar_elemento', description: 'Quita un elemento de la biblioteca de Beagu Studio. Las capas que ya lo usan en proyectos guardados no se borran (un icono que falta se ve como «?»).', inputSchema: { type: 'object', properties: { nombre: { type: 'string', description: 'Nombre o id del elemento' } }, required: ['nombre'] } },
];

/* ---------- Fase G.5: kit de marca (kit_de_marca) ---------- */
/** de dónde sale un kit, para decírselo a Claude */
const origenKit = archivo => `${archivo ? archivo : 'valores por defecto del conector'}${archivo && /exportados/.test(archivo) ? ' (el que {{autor}} ha dejado en la app)' : ''}`;
function kitDeMarca(args = {}) {
  const uno = id => {
    const K = kitMarca(id), ia = id === KIT_IA, base = readJson(path.join(__dirname, '..', 'kits-de-marca', id + '.json'), null) || (!ia && readJson(path.join(__dirname, '..', 'kit-de-marca.json'), null)) || readJson(path.join(__dirname, '..', '..', 'docs', 'marca', ia ? 'burbujas.json' : 'kit.json'), {});
    const { archivo, ...kit } = { ...base, ...K, piezas: K.piezas || base.piezas, animacion: K.animacion || base.animacion, fuentes: K.fuentes || base.fuentes };
    if (ia) return `Kit de marca de ${kit.nombre} (${kit.usuario}), para TikTok (también Reels y Shorts). Origen: ${origenKit(archivo)}.\n`
      + 'Tamaños en px sobre 1080×1920 (vertical) y 1920×1080 (horizontal). Para usarlo en un short pon "marca":"burbujas" en el guion de montar_short o crear_short_proyecto: subtítulos en Nunito Black con contorno morado noche y la palabra que suena en cian, '
      + 'rótulos "gancho", "mensaje" y "serie" (y "serie":"#03" en el guion) y, con "formato":"dividida", la cámara arriba y la pantalla del móvil abajo. En crear_animacion los textos van en la fuente «Nunito» (700, 800 o 900).\n\n' + JSON.stringify(kit, null, 1);
    return `Kit de marca de ${kit.nombre} (${kit.usuario}). Origen: ${origenKit(archivo)}.\n`
      + 'Tamaños en px sobre 1080×1920 (vertical) y 1920×1080 (horizontal). Por defecto los textos y subtítulos que crea Claude ya usan Bricolage Grotesque, y montar_short usa «estilo»:"marca".\n\n' + JSON.stringify(kit, null, 1);
  };
  if (args.marca != null && args.marca !== '') {
    const id = idKitMarca(args.marca);
    if (!id) throw new Error(`«marca» "${args.marca}" no existe: usa ${KITS_MARCA.map(k => `"${k}"`).join(' o ')}.`);
    return uno(id);
  }
  return `Kits de marca disponibles (pide uno con «marca»; sin ella, este es el de {{marca}}):\n${KITS_MARCA.map(id => { const k = kitMarca(id); return `- ${id}: ${k.nombre} (${k.usuario}). Origen: ${origenKit(k.archivo)}.`; }).join('\n')}\n\n` + uno(KIT_CO);
}
TOOLS.push({ name: 'kit_de_marca', description: 'Solo lectura: los kits de marca. Sin «marca» lista los kits que hay (principal, burbujas) y da el de Mi canal: los colores (cian oscuro {{oscuro}}, cian claro {{resalte}}, papel y tinta), las tipografías (Bricolage Grotesque, IBM Plex Mono), el usuario, cada pieza (subtítulos, título de arriba, portada, lugar o ruta, datos, antes/después, partes) con su estilo, tamaño, posición y animación. Con «marca»:"burbujas" da el de Burbujas (TikTok): Nunito, morado noche {{noche}}, cian {{acento}}, lila y tinta, y sus piezas (subtítulos, gancho, mensaje «Copia esto», serie, fondo) y la pantalla dividida. Lee el kit que {{autor}} haya dejado en la app y, si no, el que va con el conector.', inputSchema: { type: 'object', properties: { marca: { type: 'string', enum: KITS_MARCA, description: 'Qué kit: "principal" (por defecto) o "burbujas".' } } } });

/* ---------- O.5: rutas GPS (leer_gpx y la capa «ruta») ----------
   El lector es el mismo código que puede usar la app (app/servidor/gpx.cjs). La capa {"type":"ruta","gpx":"…"} la expande la app en capas
   normales (rutaLayers de src/model/scene.js), pero la app no lee archivos del disco: aquí se meten en la capa los puntos simplificados. */
let GPXLIB = null;
function gpxLib() {
  if (GPXLIB) return GPXLIB;
  const cands = [];
  try { cands.push(path.join(appDir(), 'app', 'servidor', 'gpx.cjs')); } catch (e) { /* sin app: el de al lado (código fuente) */ }
  cands.push(path.join(__dirname, '..', '..', 'servidor', 'gpx.cjs'));
  const f = cands.find(c => { try { return fs.existsSync(c); } catch (e) { return false; } });
  if (!f) throw new Error('Esta versión de Beagu Studio no trae el lector de rutas (falta app/servidor/gpx.cjs). Actualiza la carpeta de la app.');
  return (GPXLIB = require(f));
}
function gpxFile(ruta) {
  if (!ruta) throw new Error('Falta «ruta»: la ruta completa de un .gpx o .tcx, p. ej. D:\\Videos\\…\\ruta.gpx.');
  const file = path.resolve(String(ruta).trim().replace(/^["']|["']$/g, ''));
  let st; try { st = fs.statSync(file); } catch (e) { throw new Error(`No existe «${file}».`); }
  if (!st.isFile() || !['.gpx', '.tcx'].includes(path.extname(file).toLowerCase())) throw new Error(`«${file}» no es un .gpx ni un .tcx.`);
  return file;
}
function leerGpx(args) {
  const r = gpxLib().leerRuta(gpxFile(args.ruta));
  const x = r.resumen, coma = v => String(v).replace('.', ',');
  const lineas = [`Ruta ${r.formato.toUpperCase()} de ${path.basename(String(args.ruta))}: ${coma(x.km)} km${x.desnivelPos != null ? `, +${x.desnivelPos} m / -${x.desnivelNeg} m` : ''}${x.duracion ? `, ${x.duracion} en total (${x.movimiento} en movimiento)` : ''}.`];
  if (x.altMax != null) lineas.push(`Altitud: mínima ${coma(x.altMin)} m, máxima ${coma(x.altMax)} m.`);
  if (x.ritmo) lineas.push(`Ritmo medio en movimiento: ${x.ritmo}.`);
  if (x.fcMedia) lineas.push(`Frecuencia cardíaca: media ${x.fcMedia}, máxima ${x.fcMax}.`); else lineas.push('Sin frecuencia cardíaca en el archivo.');
  lineas.push('Para animarla: {"type":"ruta","gpx":"' + String(args.ruta).replace(/\\/g, '\\\\') + '"} en crear_animacion (sección timeline de la guía).');
  return lineas.join('\n') + '\n' + JSON.stringify(x);
}
/** mete en cada capa «ruta» con «gpx» los puntos simplificados, el perfil y los datos (la app no lee archivos) */
function prepararRutas(layers, errs, where = 'Capa') {
  return layers.map((L, i) => {
    if (!L || typeof L !== 'object' || L.type !== 'ruta' || typeof L.gpx !== 'string') return L;
    try {
      const r = gpxLib().leerRuta(gpxFile(L.gpx));
      return { ...L, puntos: r.puntos, alt: r.perfil, sub: r.subida, datos: r.resumen };
    } catch (e) { errs.push(`${where} ${i}: ${e.message}`); return L; }
  });
}

/* ---------- P.4: «km · altitud» de cada clip (hora del nombre del archivo cruzada con la hora de los puntos del GPX) ---------- */
/** el lector de rutas con hora (P.4): el de la app si ya es el nuevo, y si no el de al lado */
let GPXP4 = null;
function gpxHora() {
  if (GPXP4) return GPXP4;
  const cands = [];
  try { cands.push(path.join(appDir(), 'app', 'servidor', 'gpx.cjs')); } catch (e) { /* sin app */ }
  cands.push(path.join(__dirname, '..', '..', 'servidor', 'gpx.cjs'));
  for (const c of cands) { try { if (fs.existsSync(c)) { const m = require(c); if (typeof m.serieRuta === 'function') return (GPXP4 = m); } } catch (e) { /* siguiente */ } }
  throw new Error('Esta versión de Beagu Studio no trae el cruce de la ruta con la hora de los clips (servidor/gpx.cjs es antiguo). Actualiza la carpeta de la app.');
}
function posicionesClips(gpx, archivos, huso = 2) {
  if (!Number.isFinite(+huso) || Math.abs(+huso) > 14) throw new Error('«huso» son las horas de diferencia con UTC del reloj del móvil (2 = UTC+2).');
  const G = gpxHora(), serie = G.serieRuta(gpxFile(gpx));
  return {
    serie, clips: archivos.map(f => {
      const nombre = path.basename(f), t = G.horaDeNombre(nombre, +huso);
      if (t == null) return { archivo: f, nombre, error: 'el nombre no trae la hora (VID_AAAAMMDD_HHMMSS)' };
      const p = G.posicionEn(serie, t);
      return { archivo: f, nombre, hora: new Date(t + (+huso) * 3600000).toISOString().slice(11, 19), km: Math.round(p.km * 100) / 100, altitud: Math.round(p.alt), rotulo: G.rotuloKmAlt(p), ...(p.fuera > 120 ? { fuera_de_ruta_s: p.fuera } : {}) };
    }),
  };
}
function kmAltitud(args) {
  let archivos;
  if (Array.isArray(args.archivos) && args.archivos.length) archivos = args.archivos.map(f => mediaPath(f).file);
  else if (args.carpeta) archivos = servidorMod('carpeta.cjs').listarMedios(String(args.carpeta).trim().replace(/^["']|["']$/g, '')).filter(f => servidorMod('carpeta.cjs').VIDEO_EXT.includes(path.extname(f).toLowerCase()));
  else if (args.ruta) archivos = [mediaPath(args.ruta).file];
  else throw new Error('Falta «carpeta» (con los clips), «archivos» (lista de rutas) o «ruta» (un clip).');
  if (!archivos.length) throw new Error('No hay vídeos en esa carpeta.');
  const { serie, clips } = posicionesClips(args.gpx, archivos, args.huso == null ? 2 : args.huso);
  const dur = Math.round((serie.t[serie.t.length - 1] - serie.t[0]) / 60000);
  const lineas = clips.map(c => c.error ? `${c.nombre}: ${c.error}.` : `${c.nombre}  ${c.hora}  ${c.rotulo}${c.fuera_de_ruta_s ? `  (OJO: ${c.fuera_de_ruta_s} s fuera de la ruta: se da el extremo)` : ''}`);
  return `Ruta de ${dur} min y ${(Math.round(serie.km[serie.km.length - 1] * 100) / 100).toString().replace('.', ',')} km${serie.escala !== 1 ? ` (distancia declarada por el reloj; los puntos suman ${Math.round(serie.km[serie.km.length - 1] / serie.escala * 100) / 100} km)` : ''}. Hora de cada clip = hora del nombre del archivo (huso UTC${+(args.huso == null ? 2 : args.huso) >= 0 ? '+' : ''}${args.huso == null ? 2 : args.huso}).\n\n`
    + lineas.join('\n') + '\n\nPara ponerlo en un short: "gpx": "<ruta del .gpx>" en el guion de montar_short / crear_short_proyecto (un rótulo «km · altitud» al empezar cada clip), o copia el texto de arriba a un "textos".\n' + JSON.stringify(clips.map(({ archivo, ...c }) => c));
}
/** guion.gpx -> rótulos «km · altitud» (como "textos" del guion) al empezar cada vídeo del short. `gpx`: ruta, o { ruta, huso?, segundos?: 3, y?, tamano?, estilo? }. */
function rotulosGpx(g, tramos, avisos, marca = false) {
  const o = typeof g.gpx === 'string' ? { ruta: g.gpx } : g.gpx && typeof g.gpx === 'object' ? g.gpx : null;
  if (!o || !o.ruta) { avisos.push('«gpx» tiene que ser la ruta de un .gpx/.tcx o { ruta, huso?, segundos?, y?, tamano?, estilo? }: se ignora.'); return []; }
  let serie; const G = gpxHora(), huso = o.huso == null ? 2 : +o.huso;
  try { serie = G.serieRuta(gpxFile(o.ruta)); } catch (e) { avisos.push('«gpx»: ' + e.message + ' Se ignora.'); return []; }
  const out = [], vistos = new Set(), seg = clamp(+o.segundos || 3, 1, 10);
  for (const tr of tramos) {
    if (vistos.has(tr.vid.file)) continue; vistos.add(tr.vid.file);
    const t0 = G.horaDeNombre(path.basename(tr.vid.file), huso);
    if (t0 == null) { avisos.push(`«gpx»: «${path.basename(tr.vid.file)}» no trae la hora en el nombre (VID_AAAAMMDD_HHMMSS): sin rótulo de km.`); continue; }
    const p = G.posicionEn(serie, t0 + tr.desde * 1000);
    if (p.fuera > 120) avisos.push(`«gpx»: «${path.basename(tr.vid.file)}» cae ${p.fuera} s fuera de la ruta: se usa el extremo (¿huso distinto de ${huso}?).`);
    const km = G.rotuloKmAlt(p);
    if (marca && o.estilo !== 'rotulo' && o.estilo !== 'caja') { // Fase G: «Lugar o ruta» del kit; el nombre del lugar (o «km 4,8») arriba y la altitud en mono debajo
      const [km1, ...resto] = km.split(' · '), nombre = o.nombre ? String(o.nombre) : km1;
      out.push({ texto: nombre, texto2: o.nombre ? km : resto.join(' · '), video: tr.vid.file, desde: tr.desde, hasta: Math.min(tr.hasta, tr.desde + seg), ...(o.y != null ? { y: +o.y } : {}), ...(o.tamano ? { tamano: o.tamano } : {}), ...(o.x != null ? { x: +o.x } : {}), estilo: 'lugar' });
      continue;
    }
    out.push({ texto: km, video: tr.vid.file, desde: tr.desde, hasta: Math.min(tr.hasta, tr.desde + seg), y: o.y != null ? +o.y : 0.16, tamano: o.tamano || 64, estilo: o.estilo === 'rotulo' ? 'rotulo' : 'caja' });
  }
  return out;
}
TOOLS.push({ name: 'km_altitud', description: 'Cruza la hora de cada clip (la del nombre VID_AAAAMMDD_HHMMSS, hora del móvil) con un .gpx/.tcx del reloj y da el km y la altitud donde se grabó: «km 4,8 · 1.752 m». Para la tarjeta de cada clip. Pasa la carpeta de clips, una lista de archivos o un solo clip. En un short: "gpx" en el guion de montar_short / crear_short_proyecto pone ese rótulo solo.', inputSchema: { type: 'object', properties: {
  gpx: { type: 'string', description: 'Ruta completa del .gpx o .tcx (con la hora de cada punto).' }, carpeta: { type: 'string', description: 'Carpeta con los clips.' }, archivos: { type: 'array', items: { type: 'string' }, description: 'Lista de rutas de clips.' }, ruta: { type: 'string', description: 'Un solo clip.' },
  huso: { type: 'number', description: 'Horas de diferencia con UTC del reloj del móvil que puso el nombre: 2 (UTC+2) por defecto.' } }, required: ['gpx'] } });
GUIDE.shorts += '\n\n## Km y altitud por clip — "gpx"\nSi los clips son VID_AAAAMMDD_HHMMSS y tienes el .gpx/.tcx de la ruta: "gpx": "D:\\\\…\\\\ruta.gpx" en el guion (o { "ruta", "huso": 2, "segundos": 3, "y": 0.16 }) pone al empezar cada vídeo del short un rótulo «km 4,8 · 1.752 m». km_altitud({ "gpx", "carpeta" }) da la tabla de todos los clips.';
GUIDE.transcripcion += '\n\nkm_altitud({ "gpx", "carpeta" }): km y altitud de cada clip cruzando la hora del nombre con el GPX.';

/* ---------- P.10: cifras que no cuadran con el GPX (datos_que_no_cuadran) ---------- */
/** la ruta GPS de un clip: la que se pasa en «gpx» o, sin ella, un .gpx/.tcx junto al vídeo (o en «Registro de la ruta») que cubra la hora del clip; null si no hay */
function rutaDeClip(file, gpxArg, huso) {
  const h = huso == null || huso === '' ? 2 : +huso, G = gpxHora(), nombre = path.basename(file);
  if (gpxArg) return G.rutaParaCifras(gpxFile(gpxArg), nombre, h);
  const t0 = G.horaDeNombre(nombre, h); if (t0 == null) return null;
  const dir = path.dirname(file), dirs = [dir, path.join(dir, 'Registro de la ruta'), path.join(dir, '..', 'Registro de la ruta')];
  for (const d of dirs) {
    let nombres = []; try { nombres = fs.readdirSync(d).filter(n => /\.(gpx|tcx)$/i.test(n)).sort((a, b) => (/\.gpx$/i.test(b) ? 1 : 0) - (/\.gpx$/i.test(a) ? 1 : 0)); } catch (e) { continue; }
    for (const n of nombres) {
      try { const r = G.rutaParaCifras(path.join(d, n), nombre, h); if (t0 >= r.inicio - 1800000 && t0 <= r.fin + 1800000) return r; } catch (e) { /* ese archivo no vale */ }
    }
  }
  return null;
}
function avisosDatos(frases, file, gpxArg, huso) {
  try { const R = rutaDeClip(file, gpxArg, huso); return R ? servidorMod('cifras.cjs').datosQueNoCuadran(frases, R) : []; } catch (e) { if (gpxArg) throw e; return []; }
}
function bloqueDatos(frases, file, gpxArg, huso) {
  try { return servidorMod('cifras.cjs').textoDatos(avisosDatos(frases, file, gpxArg, huso)); } catch (e) { return gpxArg ? 'Cifras del GPX: ' + e.message : ''; }
}

/* ---------- P.9: avisos de privacidad en las transcripciones (avisos_privacidad) ---------- */
function avisosPrivacidad(frases) {
  try { return servidorMod('privacidad.cjs').avisosPrivacidad(frases); } catch (e) { return []; } // una app antigua sin privacidad.cjs: sin avisos
}
function bloquePrivacidad(frases) { try { return servidorMod('privacidad.cjs').textoAvisos(avisosPrivacidad(frases)); } catch (e) { return ''; } }

/* ===== Fase O.11: carpetas del canal por vídeo (servidor/canal.cjs) =====
   La carpeta de vídeos (ajustes o BEAGU_CANAL_DIR) -> «AAAA-MM Tema» con 01 Brutos … 07 Overlays, y Shorts\ para los shorts sueltos. carpeta_video elige el vídeo activo; los shorts,
   miniaturas, publicación, .srt y pre-montaje se escriben en su subcarpeta (nombre AAAA-MM_tema_tipo, sin pisar nada). Sin la carpeta del canal todo sigue como antes. */
const canalLib = () => servidorMod('canal.cjs');
const canalActivoFile = () => path.join(appDir(), 'app', 'exportados', 'canal-activo.json');
let CANAL_ACTIVO_MEM = null; // si no hay app (o no se puede escribir), se recuerda en memoria
/** el vídeo activo si su carpeta sigue existiendo: { nombre, ruta, mes, tema } o null */
function canalActivo() {
  let C; try { C = canalLib(); } catch (e) { return null; }
  let a = CANAL_ACTIVO_MEM; try { a = C.leerActivo(canalActivoFile()) || a; } catch (e) { /* sin app */ }
  if (!a) return null;
  try { return C.listarVideos(C.raiz()).find(v => v.ruta.toLowerCase() === String(a.ruta).toLowerCase()) || null; } catch (e) { return null; }
}
function fijarActivo(video) {
  CANAL_ACTIVO_MEM = video ? { ruta: video.ruta, nombre: video.nombre } : null;
  try { canalLib().guardarActivo(canalActivoFile(), video); } catch (e) { /* queda en memoria */ }
}
/** A dónde va un archivo de ese tipo: { dir, video, suelto, nota } (dir null = seguir como siempre; `nota` lo explica). `args.video_carpeta` elige el vídeo; si no, el activo.
 *  Opciones: env (nombre de la variable que, si está puesta, manda sobre el canal salvo que se pida un vídeo), silencio (sin nota si solo falta un vídeo). */
function destinoCanal(args, tipo, { env = '', silencio = false } = {}) {
  let C; try { C = canalLib(); } catch (e) { return { dir: null, nota: '' }; } // una app antigua sin canal.cjs
  const pedido = args && args.video_carpeta !== undefined && args.video_carpeta !== null && String(args.video_carpeta).trim() !== '', r = C.raiz();
  if (env && process.env[env] && !pedido) return { dir: null, nota: '' };
  if (!C.existe(r)) {
    if (pedido) throw new Error(`No existe la carpeta del canal «${r}» (BEAGU_CANAL_DIR): créala con carpeta_video({ "accion": "crear", "tema": "…" }).`);
    return { dir: null, nota: `No existe la carpeta del canal «${r}»: se guarda donde siempre (app\\exportados o la carpeta de siempre). Para ordenar por vídeo: carpeta_video({ "accion": "crear", "tema": "…" }).` };
  }
  let video = null;
  if (pedido) {
    video = C.buscarVideo(args.video_carpeta, r);
    if (!video) throw new Error(`No encuentro la carpeta de vídeo «${args.video_carpeta}» en ${r}. Hay: ${C.listarVideos(r).map(v => v.nombre).join(', ') || 'ninguna'}. Créala con carpeta_video({ "accion": "crear", "tema": "…" }).`);
  } else video = canalActivo();
  const d = C.destino(r, video, tipo);
  if (!d) return { dir: null, nota: silencio ? '' : `No hay vídeo activo en el canal (carpeta_video activar o crear, o «video_carpeta»): ${tipo} se guarda donde siempre.` };
  return { dir: d.dir, video: d.video, suelto: d.suelto, nota: d.suelto ? `Carpeta del canal: shorts sueltos (${d.dir}).` : `Carpeta del canal: «${d.video.nombre}» › ${path.basename(d.dir)}.` };
}
function carpetaVideo(args) {
  const C = canalLib(), r = C.raiz(), accion = String(args.accion || 'listar').toLowerCase();
  const cuenta = v => C.ORDEN.map(k => { let n = 0; try { n = fs.readdirSync(path.join(v.ruta, C.SUBCARPETAS[k])).length; } catch (e) { /* aún no existe */ } return `${C.SUBCARPETAS[k]}: ${n}`; }).join(' · ');
  const act = canalActivo(), activo = act ? `Vídeo activo: «${act.nombre}».` : 'Ningún vídeo activo (los shorts van a Shorts\\ y lo demás donde siempre).';
  if (accion === 'listar' || accion === 'ver') {
    if (!C.existe(r)) return `La carpeta del canal «${r}» no existe todavía (BEAGU_CANAL_DIR la cambia). Créala con carpeta_video({ "accion": "crear", "tema": "Ruta al mirador" }): hace «AAAA-MM Tema» con 01 Brutos, 02 DaVinci, 03 Final, 04 Shorts, 05 Miniaturas, 06 Publicación y 07 Overlays.\nMientras tanto todo se guarda donde siempre.`;
    const lista = C.listarVideos(r);
    if (accion === 'ver') return activo + (act ? '\n' + cuenta(act) : '');
    return `Canal: ${r}\n${activo}\n\n` + (lista.length ? lista.map(v => `${act && act.ruta === v.ruta ? '▶ ' : '  '}${v.nombre}  (${cuenta(v)})`).join('\n') : 'Todavía no hay carpetas de vídeo.') + '\n\nShorts sueltos: ' + path.join(r, C.SHORTS_SUELTOS) + '\nPara usar uno: carpeta_video({ "accion": "activar", "nombre": "…" }); o pasa «video_carpeta» a montar_short, exportar_miniatura, guardar_publicacion, guardar_srt o sacar_fotogramas.';
  }
  if (accion === 'crear') {
    const existia = C.existe(r), v = C.crearVideo(r, { tema: args.tema, fecha: args.fecha });
    if (args.activar !== false) fijarActivo(v);
    return `${v.creada ? 'Creada' : 'Ya existía (se reutiliza; no se toca nada de dentro)'}: ${v.ruta}${existia ? '' : `\n(Se ha creado también la carpeta del canal ${r}, con Shorts\\, _Recursos\\ y _Archivo\\.)`}\nSubcarpetas: ${C.ORDEN.map(k => C.SUBCARPETAS[k]).join(', ')}.\n${args.activar !== false ? `Es el vídeo activo: sus shorts, miniaturas, publicación, .srt y pre-montaje se guardan aquí.` : 'No se ha activado (activar:false).'}`;
  }
  if (accion === 'activar') {
    if (!C.existe(r)) throw new Error(`No existe la carpeta del canal «${r}»: créala primero con carpeta_video({ "accion": "crear", "tema": "…" }).`);
    const t = args.nombre || args.tema; if (!t) throw new Error('Falta «nombre»: la carpeta del vídeo (entera o parte: "maliciosa", "2026-02").');
    const v = C.buscarVideo(t, r);
    if (!v) throw new Error(`No encuentro «${t}». Hay: ${C.listarVideos(r).map(x => x.nombre).join(', ') || 'ninguna'}.`);
    fijarActivo(v); return `Vídeo activo: «${v.nombre}». ${cuenta(v)}`;
  }
  if (accion === 'desactivar') { fijarActivo(null); return 'Ya no hay vídeo activo: los shorts van a Shorts\\ y lo demás donde siempre.'; }
  throw new Error('«accion» tiene que ser listar, crear, activar, ver o desactivar.');
}
TOOLS.push({ name: 'carpeta_video', description: 'Carpetas del canal por vídeo (la carpeta de vídeos de los ajustes): una carpeta «AAAA-MM Tema» por vídeo largo con 01 Brutos, 02 DaVinci, 03 Final, 04 Shorts, 05 Miniaturas, 06 Publicación y 07 Overlays, y Shorts\\ para los shorts sueltos. Acciones: listar, crear {tema, fecha?} (y queda activa), activar {nombre}, ver, desactivar. Con un vídeo activo (o «video_carpeta» en la herramienta), montar_short, exportar_miniatura, guardar_publicacion, guardar_srt y sacar_fotogramas guardan en la subcarpeta que toca con el nombre AAAA-MM_tema_tipo y sin pisar nada; sin vídeo, los shorts van a Shorts\\. Si la carpeta del canal no existe todo se guarda como antes.', inputSchema: { type: 'object', properties: {
  accion: { type: 'string', enum: ['listar', 'crear', 'activar', 'ver', 'desactivar'], description: 'listar (por defecto), crear, activar, ver o desactivar.' },
  tema: { type: 'string', description: 'crear: el tema del vídeo («Ruta al mirador»); la carpeta será «AAAA-MM Ruta al mirador».' },
  fecha: { type: 'string', description: 'crear: AAAA-MM o AAAA-MM-DD (por defecto, hoy).' },
  nombre: { type: 'string', description: 'activar: la carpeta del vídeo, entera o parte del nombre.' },
  activar: { type: 'boolean', description: 'crear: false para no dejarla como vídeo activo.' } }, required: [] } });
GUIDE.shorts += '\n\n## Carpetas del canal — carpeta_video\ncarpeta_video({"accion":"crear","tema":"Ruta al mirador"}) hace AAAA-MM Ruta al mirador con 01 Brutos … 07 Overlays y la deja activa: montar_short guarda el short (y su .txt) en 04 Shorts como AAAA-MM_tema_short_nombre.mp4, sin pisar nada ("-2", "-3"). "video_carpeta" elige otro vídeo en esa llamada. Sin vídeo activo, los shorts van a Canal\\\\Shorts. Si no existe la carpeta de los vídeos, todo se guarda como antes y la respuesta lo dice.';
GUIDE.miniaturas += '\n\nCon un vídeo activo (carpeta_video) o «video_carpeta», exportar_miniatura guarda en 05 Miniaturas, guardar_publicacion y guardar_srt en 06 Publicación y los fotogramas de sacar_fotogramas se copian a 05 Miniaturas\\Fuentes (siguen también en app/medios/fotogramas/ para crear_miniatura).';
/* ===== fin de la Fase O.11 ===== */
/* ===== Fase P: tomas falsas (P.3), transcribir una carpeta (P.1) y pre-montaje para DaVinci (O.10) =====
   La lógica está en app/servidor (tomas.cjs, alucinaciones.cjs, carpeta.cjs, premontaje.cjs): aquí solo el pegamento con el conector. */
function servidorMod(nombre) {
  const cands = [];
  try { cands.push(path.join(appDir(), 'app', 'servidor', nombre)); } catch (e) { /* sin app: el de al lado (código fuente) */ }
  cands.push(path.join(__dirname, '..', '..', 'servidor', nombre));
  const f = cands.find(c => { try { return fs.existsSync(c); } catch (e) { return false; } });
  if (!f) throw new Error(`Esta versión de Beagu Studio no trae servidor/${nombre}. Actualiza la carpeta de la app.`);
  return require(f);
}
/** las palabras guardadas de un vídeo SIN las dudosas (P.2) + sus rangos de voz; lanza si no hay transcripción */
function transcripcionBuena(file) {
  const T = transLib(), lib = whisperLib(), id = T.identidad(file);
  const cargadas = T.listar(T.dirDe(path.join(appDir(), 'app')), id, { version: lib.VERSION || 1 }).map(e => T.cargar(e)).filter(Boolean);
  if (!cargadas.length) throw new Error(`No hay transcripción guardada de «${path.basename(file)}»: hazla con transcribir_medio({ "ruta": "${file}" }) o con transcribir_carpeta.`);
  const VOZ = servidorMod('voz.cjs'), palabras = T.palabrasDe(cargadas); // con los segundos corregidos, si el vídeo ya se ha escuchado (servidor/voz.cjs)
  return { id, cargadas, palabras: VOZ.repara(palabras, VOZ.leer(path.join(appDir(), 'app'), id.file)), dur: Math.max(...cargadas.map(e => e.hasta)), voz: cargadas.flatMap(e => (Array.isArray(e.r.voz) ? e.r.voz : [])), dudosos: cargadas.flatMap(e => e.r.dudosos || []) };
}
/** limpiar_tomas: los tramos a quedarse y a quitar de un bruto, con su motivo */
function limpiarTomas(args) {
  const { file } = mediaPath(args.ruta), tx = transcripcionBuena(file), res = servidorMod('tomas.cjs').detectarTomas(tx.palabras, { duracion: tx.dur });
  const corta = t => (t.length > 100 ? t.slice(0, 97) + '…' : t);
  // P.3b: vista previa de lo que se quitaría (texto y tiempos), opcionalmente solo en un rango del archivo (el trozo que va a ir al short)
  const d0 = Number.isFinite(+args.desde) ? +args.desde : -Infinity, h0 = Number.isFinite(+args.hasta) ? +args.hasta : Infinity;
  const enRango = res.tramos.filter(t => t.hasta > d0 && t.desde < h0), quitar = enRango.filter(t => t.accion === 'quitar');
  const rango = Number.isFinite(d0) || Number.isFinite(h0) ? ` entre ${s1(Math.max(0, d0))} y ${Number.isFinite(h0) ? s1(h0) : 'el final'} s` : '';
  const previa = quitar.map(t => `  [${s1(t.desde)}–${s1(t.hasta)}] (${t.motivo}) «${corta(t.texto)}»`);
  const cab = `«${path.basename(file)}»: ${res.tomas} ${res.tomas === 1 ? 'toma falsa' : 'tomas falsas'} (${s1(res.quitar)} s a quitar, ${s1(res.quedan)} s que se quedan; segundos del archivo).`
    + (tx.dudosos.length ? `\nDudoso (Whisper repite o inventa, ya fuera): ${tx.dudosos.map(d => `${s1(d.desde)}–${s1(d.hasta)} s`).slice(0, 6).join(', ')}.` : '');
  const vista = `VISTA PREVIA — se quitaría${rango} (${quitar.length} ${quitar.length === 1 ? 'tramo' : 'tramos'}, ${s1(quitar.reduce((x, t) => x + Math.min(t.hasta, h0) - Math.max(t.desde, d0), 0))} s):\n` + (previa.length ? previa.slice(0, 150).join('\n') : '  nada: no hay tomas falsas.');
  const aviso = '\n\nOjo: es un detector por palabras, no oye el audio; no quita frases enteras que no se repiten, pero revisa los QUITAR dudosos. Úsalo en un short con "tomas":"limpias" en el guion.';
  if (args.previsualizar === true) return cab + '\n\n' + vista + aviso;
  const lineas = enRango.slice(0, 150).map(t => `${t.accion === 'quitar' ? 'QUITAR   ' : 'quedarse '}[${s1(t.desde)}–${s1(t.hasta)}]${t.motivo ? ' (' + t.motivo + ')' : ''} «${corta(t.texto)}»`);
  return cab + '\n\n' + vista + '\n\nTODO EL BRUTO:\n' + lineas.join('\n') + (enRango.length > 150 ? `\n… (${enRango.length - 150} tramos más)` : '') + aviso;
}
/** tomas:"limpias" del guion de los shorts: cada tramo se parte en lo que queda sin las tomas falsas (como silencios). Después de esto se quitan los silencios. */
async function quitarTomas(tramos, vid0, g, avisos) {
  const gi = tr => (tr.gi != null ? tr.gi : tr.i); // posición en el guion (tr.i se renumera al trocear)
  const modo = tr => { const t = Array.isArray(g.tramos) ? g.tramos[gi(tr)] : null, v = t && t.tomas !== undefined ? t.tomas : g.tomas; return v === 'limpias' || v === true ? 'limpias' : v === 'falsas' ? 'falsas' : null; };
  const quiere = tr => modo(tr) !== null;
  if (g.tomas !== undefined && !['limpias', 'falsas'].includes(g.tomas) && g.tomas !== true && g.tomas !== false) avisos.push('«tomas» tiene que ser "limpias" o "falsas": se ignora.');
  if (!tramos.some(quiere)) return tramos;
  const TOM = servidorMod('tomas.cjs'), dets = new Map(), out = []; // F-8: la detección de cada vídeo, con su propia transcripción
  const blos = new Map(); // P.8: "falsas", los trozos graciosos de cada vídeo
  const bloopers = v => { if (!blos.has(v.file)) { try { blos.set(v.file, bloopersDe(v.file)); } catch (e) { throw new Error('«tomas»: "falsas" necesita la transcripción del vídeo. ' + e.message); } } return blos.get(v.file); };
  const detectar = v => {
    if (!dets.has(v.file)) {
      let tx; try { tx = transcripcionBuena(v.file); } catch (e) { throw new Error('«tomas»: "limpias" necesita la transcripción del vídeo. ' + e.message); }
      dets.set(v.file, TOM.detectarTomas(tx.palabras, { duracion: tx.dur }));
    }
    return dets.get(v.file);
  };
  for (const tr of tramos) { // en orden: así el montaje conserva el orden del guion aunque cambie de vídeo
    if (!quiere(tr)) { out.push(tr); continue; }
    if (modo(tr) === 'falsas') { // solo los bloopers que caen en este tramo
      const b = bloopers(tr.vid || vid0), w0 = `tramos[${gi(tr)}]`, tz = b.elegidos.map(e => [Math.max(e.desde, tr.desde), Math.min(e.hasta, tr.hasta)]).filter(([x, y]) => y - x >= 0.3);
      if (!tz.length) { avisos.push(`${w0}: sin tomas falsas graciosas en este tramo${b.excluidos ? ` (${b.excluidos} descartada(s) por privacidad)` : ''}: se ha quitado.`); continue; }
      avisos.push(`${w0}: solo las tomas falsas (${tz.length} trozo${tz.length === 1 ? '' : 's'}, ${s1(tz.reduce((x, [a, c]) => x + c - a, 0))} s): ${b.elegidos.filter(e => e.hasta > tr.desde && e.desde < tr.hasta).slice(0, 5).map(e => `[${s1(e.desde)}–${s1(e.hasta)}] «${e.texto.length > 50 ? e.texto.slice(0, 47) + '…' : e.texto}»`).join(' · ')}.`);
      out.push(...trocearTramo(tr, tz, null)); continue;
    }
    const res = detectar(tr.vid || vid0), trozos = TOM.trozosQueSeQuedan(res.tramos, tr.desde, tr.hasta), quedan = trozos.reduce((s, [a, b]) => s + b - a, 0), w = `tramos[${gi(tr)}]`;
    if (!trozos.length) { avisos.push(`${w}: todo lo que dice es toma falsa: se ha quitado entero.`); continue; }
    avisos.push(`${w}: ${tr.len - quedan < 0.05 ? 'sin tomas falsas que quitar' : `${s1(tr.len - quedan)} s de tomas falsas quitados`} (${trozos.length} trozo${trozos.length === 1 ? '' : 's'}).`);
    const fuera = res.tramos.filter(t => t.accion === 'quitar' && t.hasta > tr.desde && t.desde < tr.hasta); // P.3b: qué se quita, con texto y tiempos
    if (fuera.length && tr.len - quedan >= 0.05) avisos.push(`${w}: se quita ${fuera.slice(0, 6).map(t => `[${s1(t.desde)}–${s1(t.hasta)}] «${t.texto.length > 60 ? t.texto.slice(0, 57) + '…' : t.texto}»`).join(' · ')}${fuera.length > 6 ? ` · … (${fuera.length - 6} más)` : ''}. Si falta algo, mira limpiar_tomas.`);
    out.push(...trocearTramo(tr, trozos, null));
  }
  if (!out.length) throw new Error('«tomas»: ha quitado todos los tramos del guion (todo eran tomas falsas). Elige otro trozo.');
  if (out.length > MAX_SUBTRAMOS) throw new Error(`Quitar las tomas falsas deja ${out.length} trozos: el máximo son ${MAX_SUBTRAMOS}. Usa menos tramos.`);
  let off = 0; out.forEach((t, k) => { t.i = k; t.off = off; off += t.len; });
  return out;
}
/* ---------- P.8: recopilatorio de tomas falsas de un tramo ("tomas":"falsas") ----------
   Lo contrario de "limpias": de lo que se descarta (arranques fallidos, «¿qué digo?», tropiezos, tacos, risas) se eligen los trozos más graciosos (servidor/bloopers.cjs).
   Nunca entra un trozo que toque un aviso de privacidad (P.9). */
function bloopersDe(file, op = {}) {
  const tx = transcripcionBuena(file), res = servidorMod('tomas.cjs').detectarTomas(tx.palabras, { duracion: tx.dur });
  const frases = tx.cargadas.flatMap(e => e.r.frases || []).filter(f => !f.dudoso), avisos = avisosPrivacidad(frases);
  const toca = t => avisosPrivacidad([{ desde: 0, hasta: 1, texto: t }]).length > 0;
  const b = servidorMod('bloopers.cjs').elegirBloopers(res.tramos, { avisos, toca, duracion: tx.dur, palabras: tx.palabras, ...op });
  return { ...b, dur: tx.dur, privacidad: avisos.length };
}
TOOLS.push({ name: 'limpiar_tomas', description: 'Detecta las tomas falsas y muletillas de un bruto transcrito (arranques repetidos de la misma frase: se queda la última; «¿qué digo?», «no, perdón», «vale, vale», «espera»; frases cortadas) y devuelve los tramos a QUITAR y a quedarse, con su motivo y los segundos del archivo. Necesita la transcripción guardada (transcribir_medio o transcribir_carpeta). En un short: "tomas":"limpias" en el guion. Ver guia_beagu_studio({"seccion":"transcripcion"}).', inputSchema: { type: 'object', properties: { ruta: { type: 'string', description: 'Ruta completa del vídeo o audio bruto, ya transcrito.' }, previsualizar: { type: 'boolean', description: 'true: solo la vista previa de lo que se quitaría (texto y segundos), sin la lista de todo el bruto. Por defecto se da la vista previa y luego todo el bruto.' }, desde: { type: 'number', description: 'Segundo del archivo desde el que mirar (el trozo que irá al short).' }, hasta: { type: 'number', description: 'Segundo del archivo hasta el que mirar.' } }, required: ['ruta'] } });
GUIDE.shorts += '\n\n## Tomas falsas — "tomas":"limpias"\nSi el vídeo es un bruto con arranques repetidos y tropiezos, pon "tomas":"limpias" (en el guion o en un tramo): cada tramo se parte quitando las tomas falsas y muletillas que detecta limpiar_tomas (se queda la última toma). Necesita la transcripción guardada; se combina con "silencios".';
GUIDE.transcripcion += '\n\nTomas falsas: limpiar_tomas({"ruta"}) lista lo que se quita y lo que se queda (arranques repetidos, «¿qué digo?», «no, perdón»…). Lo que Whisper repite en bucle o inventa sin voz sale marcado como dudoso y no va a subtítulos ni shorts.';
/* ---------- exportar_animacion: rótulos para DaVinci en MOV con transparencia, sin abrir la app (22/12/2026) ----------
   Lanza scripts/exportar-rotulos (pinta con el motor de la app en un navegador sin ventana y lee la última copia de seguridad). Corre en
   segundo plano: se vuelve a llamar con los mismos argumentos para ver el avance. */
const EXPORTES = new Map(); // argumentos -> trabajo
const nodoDelEquipo = () => { try { if (spawnSync('node', ['--version'], { windowsHide: true, timeout: 8000 }).status === 0) return 'node'; } catch (e) { /* no está en el PATH */ } return process.execPath; };
function argumentosExportar(args) {
  const app = path.join(appDir(), 'app'), guion = path.join(app, 'scripts', 'exportar-rotulos', 'exportar-rotulos.mjs'), buscar = String(args.buscar || '').trim();
  if (!buscar) throw new Error('Falta «buscar»: un trozo del nombre de las animaciones, p. ej. "Vuelta · R" (todas las de ese vídeo). Mira los nombres con listar_proyectos.');
  if (!fs.existsSync(guion)) throw new Error('Esta copia de Beagu Studio no trae scripts/exportar-rotulos: actualiza la app.');
  const d = args.carpeta ? { dir: path.resolve(String(args.carpeta).trim().replace(/^["']|["']$/g, '')), nota: '' } : destinoCanal(args, 'overlay');
  const dir = d.dir || path.join(app, 'exportados', 'overlays'), solo = (Array.isArray(args.solo) ? args.solo : args.solo ? [args.solo] : []).map(x => String(x).trim()).filter(Boolean);
  const a = [guion, '--buscar', buscar, '--salida', dir, '--formato', args.formato === 'png' ? 'png' : 'mov'];
  if (solo.length) a.push('--solo', solo.join(','));
  if (args.hoja) { const h = path.resolve(String(args.hoja)); if (!fs.existsSync(h)) throw new Error(`No existe la hoja de montaje «${h}».`); a.push('--hoja', h); }
  if (args.lista) a.push('--lista');
  return { app, dir, a, nota: d.nota };
}
function textoExportar(job) {
  const seg = Math.round(((job.fin || Date.now()) - job.inicio) / 1000), hechos = job.lineas.filter(l => l.startsWith('HECHO')).length, n = Number((/· (\d+) rótulos/.exec(job.lineas[0] || '') || [])[1]) || 0;
  if (job.estado === 'en curso') return `Exportando a DaVinci: ${hechos} de ${n || '…'} rótulos (${seg} s). Vuelve a llamar a exportar_animacion con los mismos argumentos para ver cómo va (no se empieza otra); con "cancelar":true se para.`;
  if (job.estado === 'cancelado') return `Exportación cancelada con ${hechos} de ${n} rótulos hechos.`;
  if (job.estado === 'error') throw new Error('No se han podido exportar los rótulos: ' + (job.error.trim().split(/\r?\n/).slice(-3).join(' ') || job.lineas.slice(-2).join(' ')));
  const cuerpo = job.lineas.filter(l => !/^Pintando/.test(l)).join('\n');
  return job.lista ? cuerpo : `${cuerpo}\n${job.nota ? job.nota + '\n' : ''}Son los proyectos tal y como estaban en la última copia (la fecha de arriba): si {{autor}} ha retocado algo después, la app hace otra copia a los pocos minutos de tenerla abierta. En DaVinci se arrastran a una pista encima del vídeo; si uno sale con el fondo negro: Atributos de clip › Modo alfa › Directo.`;
}
async function exportarAnimacion(args) {
  const { app, a, nota } = argumentosExportar(args), clave = JSON.stringify(a);
  let job = EXPORTES.get(clave);
  if (args.cancelar) { if (job && job.estado === 'en curso') { job.estado = 'cancelado'; job.p.stdin.on('error', () => {}); job.p.stdin.write('cancelar\n'); const fuerza = setTimeout(() => job.p.kill(), 15000); await job.promesa; clearTimeout(fuerza); return textoExportar(job); } return 'No hay ninguna exportación así en marcha.'; }
  if (!job || (job.estado !== 'en curso' && Date.now() - job.fin > 60000)) {
    const otro = [...EXPORTES.values()].find(j => j.estado === 'en curso'); if (otro) throw new Error('Ya hay otra exportación en marcha: espera a que acabe (la tarjeta gráfica va de una en una).');
    job = { estado: 'en curso', inicio: Date.now(), lineas: [], error: '', nota, lista: !!args.lista, p: spawn(nodoDelEquipo(), a, { cwd: app, windowsHide: true }) };
    let resto = ''; job.p.stdout.setEncoding('utf8').on('data', d => { const l = (resto + d).split(/\r?\n/); resto = l.pop(); job.lineas.push(...l.filter(Boolean)); }); job.p.stderr.setEncoding('utf8').on('data', d => { job.error = (job.error + d).slice(-4000); });
    job.promesa = new Promise(res => { const fin = c => { if (job.fin) return; if (resto) job.lineas.push(resto); job.fin = Date.now(); if (job.estado === 'en curso') job.estado = c === 0 ? 'listo' : 'error'; res(); }; job.p.on('error', e => { job.error += e.message; fin(-1); }); job.p.on('close', fin); });
    EXPORTES.set(clave, job);
  }
  await Promise.race([job.promesa, new Promise(r => setTimeout(r, ESPERA_TRANSCRIPCION()))]);
  return textoExportar(job);
}
TOOLS.push({ name: 'exportar_animacion', description: 'Deja las animaciones (rótulos, gráficos, mapas) listas para DaVinci SIN que {{autor}} abra la app: un MOV con transparencia por animación (ProRes 4444, 2560×1440 a 29,97 fps, color BT.709) en «07 Overlays» del vídeo activo (carpeta_video) o de «video_carpeta». Solo cuando {{autor}} pida exportar: si no, las animaciones se quedan como proyecto. Lee la última copia de seguridad de la app, así que respeta sus retoques. Con "lista":true solo enseña cuáles exportaría. Sustituye los MOV que ya hubiera con el mismo nombre. Si tarda devuelve el avance: vuelve a llamarla igual.', inputSchema: { type: 'object', properties: {
  buscar: { type: 'string', description: 'Trozo del nombre de las animaciones, sin importar mayúsculas ni tildes: "Vuelta · R" saca todas las de ese vídeo.' },
  solo: { type: 'array', items: { type: 'string' }, description: 'Opcional: solo estas, por su código o un trozo del nombre: ["R04","R12"].' },
  hoja: { type: 'string', description: 'Opcional: hoja de montaje .md con filas «| R01 | 0:17.2 | …»: añade el minuto al nombre (R01_portada_0m17.mov).' },
  formato: { type: 'string', enum: ['mov', 'png'], description: '"mov" (por defecto) o "png" (una carpeta por animación con la secuencia: pesa más, pero DaVinci siempre lee su transparencia).' },
  carpeta: { type: 'string', description: 'Opcional: otra carpeta de salida.' },
  lista: { type: 'boolean', description: 'true: solo enseña qué animaciones exportaría y con qué nombre.' },
  cancelar: { type: 'boolean', description: 'true: para la exportación en marcha con esos mismos argumentos.' },
}, required: ['buscar'] } });
GUIDE.capas += '\n\nExportar a DaVinci — exportar_animacion({"buscar":"Vuelta · R"}): solo si {{autor}} lo pide. Deja un MOV con transparencia por animación en 07 Overlays del vídeo activo, sin abrir la app. Antes, "lista":true: enseña cuáles son y a qué carpeta van (si el vídeo activo es otro, pon «video_carpeta»).';
/* ---------- P.1: transcribir_carpeta (cola, progreso y «guion del día») ----------
   Transcribe uno tras otro los vídeos de una carpeta con la misma caché que transcribir_medio y la app (lo ya guardado no se repite) y deja un .md con los
   tiempos de cada clip. Corre en segundo plano: se vuelve a llamar con los mismos argumentos para ver el avance. Los brutos solo se leen. */
const CARPETAS = new Map(); // carpeta|modelo -> trabajo
function ficheroGuionDelDia(carpeta, salida) {
  const nombre = nombreSeguro(path.basename(carpeta)) || 'carpeta';
  let f = salida ? path.resolve(String(salida).trim().replace(/^["']|["']$/g, '')) : path.join(appDir(), 'app', 'exportados', 'guion-del-dia');
  if (!/\.md$/i.test(f)) f = path.join(f, nombre + '.md');
  const rel = path.relative(carpeta, f);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('El guion del día no se escribe dentro de la carpeta de los brutos (solo se leen): indica otra «salida» o déjala en blanco (app\\exportados\\guion-del-dia).');
  return f;
}
/** transcribe (o encuentra ya guardada) la transcripción de un archivo entero -> { dur, entradas, nuevas, sinSonido } */
async function transcribirEntero(file, { modelo, idioma, signal, onProgreso }) {
  const lib = whisperLib(), T = transLib(), info = await servidorMod('ffmpeg.cjs').sondear(file);
  if (!info.audio) return { dur: info.dur, entradas: [], nuevas: 0, sinSonido: true };
  const w = modelo === 'rapido' ? { ...lib, estado: () => lib.estado('rapido'), transcribir: (f, o) => lib.transcribir(f, { ...o, modelo: 'rapido' }) } : lib;
  const a = await T.asegurar({ dir: T.dirDe(path.join(appDir(), 'app')), id: T.identidad(file), intervalos: [[0, info.dur]], dur: info.dur, idioma, whisper: w, aSrt: lib.aSrt, onProgreso, signal });
  return { dur: info.dur, entradas: a.entradas, nuevas: a.nuevas.length, sinSonido: false };
}
function lanzarCarpeta(carpeta, salida, modelo, idioma, gpx, huso) {
  const C = servidorMod('carpeta.cjs'), TOM = servidorMod('tomas.cjs'), T = transLib(), lib = whisperLib();
  const archivos = C.listarMedios(carpeta);
  if (!archivos.length) throw new Error(`No hay vídeos ni audios en «${carpeta}» (no entra en subcarpetas).`);
  const md = ficheroGuionDelDia(carpeta, salida), ctl = new AbortController();
  const job = { estado: 'en curso', carpeta, md, inicio: Date.now(), ctl, actual: 0, p: 0, msg: 'Preparando…', clips: archivos.map(f => ({ file: f, nombre: path.basename(f), estado: 'pendiente', dur: 0, frases: [], tomas: null, dudosos: [], nuevas: 0 })) };
  job.promesa = (async () => {
    for (let k = 0; k < job.clips.length; k++) {
      const c = job.clips[k]; job.actual = k; c.estado = 'transcribiendo';
      try {
        const r = await transcribirEntero(c.file, { modelo, idioma, signal: ctl.signal, onProgreso: (p, m) => { job.p = p; if (m) job.msg = m; } });
        const palabras = T.palabrasDe(r.entradas);
        Object.assign(c, { dur: r.dur, nuevas: r.nuevas, dudosos: r.entradas.flatMap(e => e.r.dudosos || []), estado: r.sinSonido ? 'sin sonido' : r.nuevas ? 'transcrito' : 'ya estaba' });
        if (palabras.length) { c.frases = lib.frasesCortas(palabras, { maxPalabras: 16, maxCaracteres: 110, pausa: .8, margen: 0 }); c.tomas = TOM.detectarTomas(palabras, { duracion: r.dur }); c.privacidad = avisosPrivacidad(c.frases); try { c.datos = avisosDatos(c.frases, c.file, gpx, huso); } catch (e) { c.datos = []; job.avisoGpx = String(e.message || e); } }
      } catch (e) {
        if (ctl.signal.aborted) { c.estado = 'cancelado'; break; }
        c.estado = 'error'; c.error = String(e.message || e).split('\n')[0].slice(0, 200);
      }
    }
    if (ctl.signal.aborted) { job.estado = 'cancelado'; job.fin = Date.now(); return; }
    const hechos = job.clips.filter(c => c.estado !== 'error');
    const texto = C.guionDelDia(job.clips, { titulo: `Guion del día · ${path.basename(carpeta)}`, modelo: hechos.length ? (lib.estado(modelo).modelo || '') : '', fecha: new Date().toISOString().slice(0, 10) });
    fs.mkdirSync(path.dirname(md), { recursive: true }); fs.writeFileSync(md, conAutor(texto), 'utf8');
    job.estado = 'listo'; job.fin = Date.now();
  })().catch(e => { job.estado = 'error'; job.error = String(e.message || e); job.fin = Date.now(); });
  return job;
}
function textoCarpeta(job) {
  const C = servidorMod('carpeta.cjs'), n = job.clips.length, seg = Math.round(((job.fin || Date.now()) - job.inicio) / 1000);
  if (job.estado === 'en curso') {
    const c = job.clips[job.actual], hechos = job.clips.filter(x => ['transcrito', 'ya estaba', 'sin sonido', 'error'].includes(x.estado)).length;
    return `Transcribiendo la carpeta «${path.basename(job.carpeta)}»: clip ${job.actual + 1} de ${n} («${c.nombre}», ${Math.round(job.p * 100)} %, ${job.msg}). Hechos ${hechos}; ${seg} s hasta ahora. `
      + 'Whisper tarda más o menos lo que dura cada vídeo (lo ya transcrito no se repite). Vuelve a llamar a transcribir_carpeta con los mismos argumentos para ver cómo va (no se empieza otra); con "cancelar":true se para.';
  }
  if (job.estado === 'error') throw new Error(job.error);
  if (job.estado === 'cancelado') return `Cancelado en el clip ${job.actual + 1} de ${n}. Lo ya transcrito queda guardado: vuelve a llamar para seguir desde ahí.`;
  const ok = job.clips.filter(c => c.estado !== 'error'), dur = ok.reduce((s, c) => s + c.dur, 0), tomas = ok.reduce((s, c) => s + ((c.tomas && c.tomas.tomas) || 0), 0);
  const nuevas = job.clips.filter(c => c.estado === 'transcrito').length, malos = job.clips.filter(c => c.estado === 'error');
  return `Carpeta «${path.basename(job.carpeta)}»: ${n} clips (${C.mmss(dur)} de material), ${nuevas} transcritos ahora y ${ok.length - nuevas} ya estaban guardados${malos.length ? `, ${malos.length} con error` : ''}; ${seg} s. ${tomas} ${tomas === 1 ? 'toma falsa detectada' : 'tomas falsas detectadas'} en total.\n`
    + `Guion del día: ${job.md}\n\n` + job.clips.map(c => `${c.nombre} (${C.mmss(c.dur)}) · ${c.error ? 'ERROR: ' + c.error : `${c.frases.length} frases${c.tomas && c.tomas.tomas ? `, ${c.tomas.tomas} tomas falsas (${Math.round(c.tomas.quitar)} s)` : ''}${c.dudosos.length ? `, ${c.dudosos.length} dudoso(s) de Whisper` : ''}${c.privacidad && c.privacidad.length ? `, ⚠ avisos_privacidad: ${c.privacidad.map(a => `${s1(a.desde)}–${s1(a.hasta)} s`).join(', ')}` : ''}${c.datos && c.datos.length ? `, ⚠ datos_que_no_cuadran: ${c.datos.map(a => `${s1(a.desde)} s`).join(', ')}` : ''}${c.estado === 'sin sonido' ? ', sin sonido' : ''}`}`).join('\n')
    + '\n\nLas transcripciones están en la caché de la app (transcribir_medio, limpiar_tomas y los shorts las encuentran solas). Lee el .md para elegir qué contar.';
}
async function transcribirCarpeta(args) {
  const crudo = String(args.carpeta || '').trim().replace(/^["']|["']$/g, '');
  if (!crudo) throw new Error('Falta «carpeta»: la ruta completa de la carpeta con los vídeos, p. ej. D:\\Videos\\Ruta.');
  const carpeta = path.resolve(crudo), modelo = args.modelo === 'rapido' ? 'rapido' : '', idioma = /^[a-z]{2,3}$|^auto$/.test(String(args.idioma || '')) ? String(args.idioma) : 'es', clave = carpeta.toLowerCase() + '|' + modelo;
  let job = CARPETAS.get(clave);
  if (args.cancelar) { if (job && job.estado === 'en curso') { job.ctl.abort(); await job.promesa; return textoCarpeta(job); } return 'No hay ninguna transcripción de esa carpeta en marcha.'; }
  if (!job || (job.estado !== 'en curso' && Date.now() - job.fin > 60000)) { job = lanzarCarpeta(carpeta, args.salida, modelo, idioma, args.gpx, args.huso); CARPETAS.set(clave, job); }
  await Promise.race([job.promesa, new Promise(r => setTimeout(r, ESPERA_TRANSCRIPCION()))]);
  return textoCarpeta(job);
}
TOOLS.push({ name: 'transcribir_carpeta', description: 'Transcribe con Whisper, uno tras otro, TODOS los vídeos de una carpeta de brutos (cola con progreso; lo ya transcrito no se repite) y deja un «guion del día» en .md (por defecto en app/exportados/guion-del-dia/) con los tiempos de cada clip, una frase por línea y las tomas falsas marcadas con ✂. Tarda más o menos lo que dura el material: si no acaba en unos segundos devuelve el avance y se vuelve a llamar con los mismos argumentos. Los brutos solo se leen. Ver guia_beagu_studio({"seccion":"transcripcion"}).', inputSchema: { type: 'object', properties: {
  carpeta: { type: 'string', description: 'Ruta completa de la carpeta (no entra en subcarpetas).' },
  modelo: { type: 'string', enum: ['rapido'], description: 'Opcional: "rapido" = borrador con el modelo turbo (si está instalado). Por defecto, el modelo normal.' },
  idioma: { type: 'string', description: 'Código del idioma ("es" por defecto).' },
  gpx: { type: 'string', description: 'Ruta del .gpx/.tcx: las cifras dichas en cada clip (km, desnivel, horas) se comparan con las suyas (datos_que_no_cuadran). Sin él se busca uno en la carpeta o en «Registro de la ruta».' },
  huso: { type: 'number', description: 'Horas de diferencia con UTC del reloj del móvil (2 por defecto).' },
  salida: { type: 'string', description: 'Opcional: carpeta o .md donde dejar el guion del día. Nunca dentro de la carpeta de los brutos.' },
  cancelar: { type: 'boolean', description: 'true: para la transcripción en marcha de esa carpeta (lo ya hecho queda guardado).' },
}, required: ['carpeta'] } });
GUIDE.transcripcion += '\n\nCarpeta entera: transcribir_carpeta({"carpeta"}) transcribe todos los clips (cola y avance; vuelve a llamarla hasta que acabe) y escribe el guion del día (.md con el [m:ss] de cada frase y ✂ en las tomas falsas): léelo para decidir qué clips usar.';
GUIDE.transcripcion += '\n\nLimpiar tomas con cuidado: limpiar_tomas({"ruta","previsualizar":true,"desde"?,"hasta"?}) enseña SOLO lo que se quitaría (texto y segundos del archivo, opcionalmente en el trozo que vas a usar) antes de montar. Solo se quitan intentos anteriores de algo que se repite y muletillas puras («¿qué digo?», «vale, perdón»): una frase completa que no se vuelve a decir se queda. Al montar con "tomas":"limpias", los avisos dicen qué texto se ha quitado.';
GUIDE.transcripcion += '\n\nAvisos en el resultado de transcribir_medio, analizar_video y transcribir_carpeta: avisos_privacidad = tramos con conversaciones de fuera de cámara, WhatsApp o llamadas, salud de familiares o mascotas, nombres de otras personas o teléfonos/correos (revísalos antes de publicar o córtalos). datos_que_no_cuadran = cifras dichas en cámara (km, «seis de ida y seis de vuelta», desnivel, horas) que no coinciden con el GPX: pasa "gpx" (y "huso", 2 por defecto) o deja el .gpx/.tcx junto a los clips o en «Registro de la ruta». Son detectores por palabras: avisan de dónde mirar.';
GUIDE.shorts += '\n\nTarjeta km · altitud: "gpx" en el guion (ruta del .gpx/.tcx, o { "ruta", "huso", "segundos", "y", "tamano", "estilo": "caja"|"rotulo" }) añade al empezar cada vídeo un rótulo «km 4,8 · 1.752 m» (hora del nombre del clip, VID_AAAAMMDD_HHMMSS, cruzada con el GPX). km_altitud({"gpx","carpeta"}) da la tabla de todos los clips.';
GUIDE.shorts += '\n\nEn crear_short_proyecto con la marca (por defecto): el rótulo de "gpx" y los "textos" con "lugar" salen como la pieza «Lugar o ruta» de la app (panel, perfil, cumbre, nombre, raya y altitud, varias capas) y los de "estilo":"caja" como el «Título de arriba» (una caja por línea con la línea discontinua); la "y" del rótulo es el borde de arriba del bloque (0,19–0,20 queda fuera de lo que tapa YouTube). Los subtítulos salen como los de «Subtitular pista» (capa «Subtítulos de A1» que recuerda su pista: en la app, «Actualizar subtítulos» funciona y conserva las frases corregidas a mano) siempre que el vídeo tenga transcripción guardada y no pases "subtitulos" ni "subtitulos_estilo". La copia de app/medios recibe la transcripción del original, desplazada, así que «Subtitular pista» encuentra las palabras sin volver a transcribir.';
GUIDE.miniaturas += '\n\nFotogramas por momento: sacar_fotogramas({"ruta","momento":"llegada"|"cima"|"esfuerzo"}) o {"cue":"mirad"} busca en la transcripción guardada dónde pasa eso y, alrededor, elige el fotograma más nítido con la cara visible (necesita el detector de caras; sin él, solo nitidez). Cada línea del resultado dice el momento y su frase. Los PNG van a app/medios/fotogramas/.';
/* ---------- el montador: separar_brutos, leer_brutos y guion_de_montaje ----------
   La lógica está en app/servidor (brutos.cjs, guion.cjs); la app enseña lo mismo en la pestaña Brutos y guarda ahí lo que el usuario corrige y elige. */
const BR = () => servidorMod('brutos.cjs'), appRaiz = () => path.join(appDir(), 'app');
/** la carpeta de brutos que se pide: «carpeta» (ruta), «video» (nombre de la carpeta del canal) o el vídeo activo */
function carpetaBrutos(args) {
  const limpio = v => String(v || '').trim().replace(/^["']|["']$/g, ''), C = canalLib();
  if (limpio(args.carpeta)) return path.resolve(limpio(args.carpeta));
  const fichas = BR().fichas(appRaiz());
  if (limpio(args.video)) {
    const f = fichas.find(x => x.id === limpio(args.video)) || null, v = f ? null : C.buscarVideo(limpio(args.video), C.raiz());
    if (f) return f.carpeta; if (v) return path.join(v.ruta, C.SUBCARPETAS.brutos);
    const q = C.slug(limpio(args.video)), l = fichas.filter(x => C.slug(x.nombre).includes(q)); if (l.length === 1) return l[0].carpeta;
    throw new Error(`No encuentro los brutos de «${args.video}». En el canal hay: ${C.listarVideos(C.raiz()).map(x => x.nombre).join(', ') || 'nada'}.`);
  }
  const a = canalActivo(); if (a) return path.join(a.ruta, C.SUBCARPETAS.brutos);
  throw new Error('Di de qué vídeo: «video» (el nombre de su carpeta en el canal, entero o parte) o «carpeta» (la ruta de los brutos).');
}
function fichaBrutos(args) {
  const { id } = BR().fichaDe(carpetaBrutos(args)); if (!BR().fichas(appRaiz()).some(f => f.id === id)) throw new Error('Esos brutos no están separados todavía: llama antes a separar_brutos con los mismos datos.');
  return BR().leer(appRaiz(), id, { version: whisperLib().VERSION || 1 });
}
const SEPARAR = new Map(); // carpeta -> trabajo
function textoFicha(f) {
  const n = BR().TIPOS, fav = f.planos.filter(p => p.fav).length;
  return `Brutos de «${f.nombre}»: ${f.clips.length} vídeos (${mmss(f.dur)}) en ${f.planos.length} planos.\n` + Object.entries(f.resumen).map(([k, r]) => `- ${n[k]} (${k}): ${r.n} planos, ${mmss(r.seg)}`).join('\n')
    + (fav ? `\n{{autor}} ha marcado ${fav} favoritos: úsalos primero.` : '') + (f.sinTranscribir.length ? `\n⚠ Sin transcribir: ${f.sinTranscribir.length} vídeos. Hasta entonces no se sabe cuándo habla: transcribir_carpeta({ "carpeta": "${f.carpeta.replace(/\\/g, '\\\\')}" }); al acabar, los planos se recalculan solos.` : '');
}
async function separarBrutos(args) {
  const dir = carpetaBrutos(args); let j = SEPARAR.get(dir.toLowerCase());
  if (args.cancelar) { if (!j || j.fin) return 'No se están separando esos brutos.'; j.ctl.abort(); await j.promesa; return 'Cancelado. Lo ya medido queda guardado.'; }
  if (!j || (j.fin && Date.now() - j.fin > 5000)) {
    j = { p: 0, m: '', ctl: new AbortController(), inicio: Date.now() }; const yo = j; SEPARAR.set(dir.toLowerCase(), j);
    yo.promesa = BR().separar(appRaiz(), dir, { signal: yo.ctl.signal, rehacer: args.rehacer === true, onProgreso: (p, m) => { yo.p = p; yo.m = m; } }).then(r => { yo.r = r; }, e => { yo.error = e; }).then(() => { yo.fin = Date.now(); });
  }
  await Promise.race([j.promesa, new Promise(r => setTimeout(r, ESPERA_TRANSCRIPCION()))]);
  if (!j.fin) return `Separando los brutos: ${Math.round(j.p * 100)} % (${j.m}). Vuelve a llamar a separar_brutos con los mismos datos para ver cómo va.`;
  if (j.error) throw j.error;
  return `${j.r.nuevos ? `${j.r.nuevos} vídeos nuevos separados en ${Math.round((j.fin - j.inicio) / 1000)} s.` : 'No había vídeos nuevos.'}${j.r.errores.length ? `\n⚠ No se han podido leer: ${j.r.errores.join('; ')}` : ''}\n${textoFicha(BR().leer(appRaiz(), j.r.id, { version: whisperLib().VERSION || 1 }))}\n\n{{autor}} los ve y los corrige en la pestaña Brutos de la app. Sigue con leer_brutos.`;
}
async function leerBrutos(args) {
  const f = fichaBrutos(args), n = BR().TIPOS, q = args.texto ? sinTildes(String(args.texto)) : '', clip = String(args.clip || '').trim();
  if (args.tipo && !n[args.tipo]) throw new Error(`«tipo» tiene que ser: ${Object.keys(n).join(', ')}.`);
  const l = f.planos.filter(p => (args.descartados ? p.fuera : !p.fuera) && (!args.tipo || p.tipo === args.tipo) && (!args.favoritos || p.fav) && (!clip || p.corto === clip || p.clip === clip) && (!q || sinTildes(p.frases.map(x => x.texto).join(' ')).includes(q)));
  const cab = textoFicha(f); if (!l.length) return cab + '\n\nNingún plano cumple lo que pides.';
  const linea = p => `${p.id} ${p.tipo}${p.fav ? ' ★' : ''} ${mmss(p.de)}–${mmss(p.a)} (${s1(p.a - p.de)} s${p.tipo === 'camara' || p.tipo === 'sinhablar' ? '' : `, ${p.camara === 'fijo' ? 'cámara quieta' : p.camara}`}${p.mejor !== undefined ? `, mejor desde ${s1(p.mejor)} s` : ''})${p.privado ? ' ⚠ PRIVADO: ' + p.privado.join(', ') : ''}${p.frases.length ? ': ' + p.frases.map(x => (x.falsa ? `[falsa: ${x.texto}]` : x.texto)).join(' ') : ''}`;
  const out = [cab, '']; let ant = '';
  for (const p of l) { if (p.clip !== ant) { const c = f.clips.find(x => x.nombre === p.clip); out.push(`## ${c.corto}${c.hora ? ' · ' + c.hora : ''} · ${mmss(c.dur)}`); ant = p.clip; } out.push(linea(p)); }
  if (!args.hoja) return out.join('\n');
  const M = l.slice(0, 30), work = workDir();
  try {
    const ruta = p => { const c = f.clips.find(x => x.nombre === p.clip); return path.join(appRaiz(), c.min, `${p.mini}.jpg`); };
    const image = await frameSheet(work, M.map(p => ({ file: ruta(p), t: 0, label: p.id.replace('@', ' @') })), { ...sheetLayout(M.length), jpg: true });
    return { content: [{ type: 'image', data: image, mimeType: 'image/jpeg' }, { type: 'text', text: out.join('\n') + (l.length > M.length ? `\n\nLa hoja enseña los ${M.length} primeros de ${l.length}: afina con «clip», «tipo» o «favoritos».` : '') }] };
  } finally { fs.rmSync(work.dir, { recursive: true, force: true }); }
}
function textoGuion(f, g) {
  const G = servidorMod('guion.cjs'), T = t => `  - ${t.corto} ${mmss(t.de)}–${mmss(t.a)} (${s1(t.dur)} s)${t.fuera ? ' [{{autor}} lo ha quitado]' : ''}${t.transicion ? ` · ${G.TRANSICIONES[t.transicion]}` : ''}${t.efecto ? ` · ${G.EFECTOS[t.efecto]}` : ''}${t.rotulo ? ` · rótulo «${t.rotulo}»` : ''}${t.encima ? ` · encima: ${t.encima.map(e => `${e.corto} ${mmss(e.de)} (${s1(e.dur)} s)`).join(', ')}` : ''}${t.texto ? `: «${t.texto.length > 160 ? t.texto.slice(0, 157) + '…' : t.texto}»` : ''}${t.avisos ? `\n    ⚠ ${t.avisos.join('\n    ⚠ ')}` : ''}`;
  return `Guion «${g.titulo}» · ${mmss(g.dur)}\n` + g.ganchos.map(h => `\n### Gancho ${h.id}: ${h.titulo} (${s1(h.dur)} s)${g.elegido === h.id ? ' ← ELEGIDO POR {{AUTOR}}' : ''}\n${h.tramos.map(T).join('\n')}${h.avisos.length ? '\n  ⚠ ' + h.avisos.join('\n  ⚠ ') : ''}`).join('\n')
    + g.bloques.map((b, i) => `\n### ${i + 1}. ${b.titulo} (${mmss(b.dur)})\n${b.tramos.map(T).join('\n')}`).join('\n');
}
async function guionDeMontaje(args) {
  const G = servidorMod('guion.cjs'), f = fichaBrutos(args); let { ganchos, bloques } = args;
  for (const k of ['ganchos', 'bloques']) if (typeof args[k] === 'string') { try { const v = JSON.parse(args[k]); if (k === 'ganchos') ganchos = v; else bloques = v; } catch (e) { throw new Error(`«${k}» no es un JSON válido.`); } }
  if (ganchos === undefined && bloques === undefined && args.davinci && f.guion) return montarEnDaVinci(f, f.guion);
  if (ganchos === undefined && bloques === undefined) return f.guion ? textoGuion(f, f.guion) : `«${f.nombre}» todavía no tiene guion: pasa «ganchos» (tres) y «bloques». Ver guia_beagu_studio({"seccion":"brutos"}).`;
  if (f.guion && ganchos === undefined) ganchos = f.guion.ganchos.map(g => ({ ...g, tramos: g.tramos.map(deVuelta) }));
  if (f.guion && bloques === undefined) bloques = f.guion.bloques.map(b => ({ ...b, tramos: b.tramos.map(deVuelta) }));
  const propuesta = { titulo: args.titulo || (f.guion && f.guion.titulo), notas: args.notas !== undefined ? args.notas : f.guion && f.guion.notas, ganchos, bloques }, opc = { version: whisperLib().VERSION || 1 };
  await servidorMod('voz.cjs').asegurar(appRaiz(), f.clips.filter(c => c.transcrito && c.existe).map(c => path.join(f.carpeta, c.nombre))); // para cortar en los silencios de verdad
  const r = args.previsualizar ? G.resolver(appRaiz(), f.id, propuesta, opc) : G.guardar(appRaiz(), f.id, propuesta, opc);
  if (r.errores.length) throw new Error(`No se ha guardado el guion. Corrige esto:\n- ${r.errores.join('\n- ')}`);
  return textoGuion(f, r.guion) + (args.previsualizar ? '\n\nEs una prueba: no se ha guardado.' : '\n\nGuardado: {{autor}} lo ve y elige el arranque en Brutos › Gancho y guion. No se ha montado ni exportado nada.') + (args.davinci && !args.previsualizar ? '\n\n' + await montarEnDaVinci(f, r.guion) : '');
}
/** deja el montaje listo para lanzarlo desde el menú de DaVinci (lo mismo que el botón «Montar en DaVinci» de la app) */
async function montarEnDaVinci(f, g) {
  const m = await servidorMod('davinci.cjs').preparar(appRaiz(), f.id, { version: whisperLib().VERSION || 1 });
  return `Montaje preparado para DaVinci: ${m.tramos} cortes, ${m.recursos} recursos, ${m.transiciones} transiciones y ${m.rotulos} rótulos (${mmss(m.duracion)}, ${m.fps} fps).`
    + (g.ganchos.length && !g.elegido ? '\n⚠ {{autor}} no ha elegido gancho: va el primero.' : '') + m.avisos.map(a => `\n⚠ ${a}`).join('')
    + (m.menu ? `\n\nLo que tiene que hacer {{autor}}: ${m.nuevo ? 'cerrar y volver a abrir DaVinci si lo tenía abierto (es la primera vez), ' : ''}abrir su proyecto o crear uno nuevo y pulsar Workspace › Scripts › ${m.menu}. Se crea una línea de tiempo nueva; no toca lo que ya hay. Desde aquí no se puede lanzar: la versión gratuita solo admite scripts desde su menú.`
      : `\n\nNo encuentro DaVinci en este ordenador. El montaje (sin rótulos ni transiciones) está en ${m.otio}: en DaVinci, File › Import › Timeline.`);
}
/* revisar_video: el vídeo terminado (servidor/revisar.cjs) */
const REVISIONES = new Map(); // id -> trabajo
function videoFinal(args) {
  const limpio = v => String(v || '').trim().replace(/^["']|["']$/g, ''), C = canalLib(), RV = servidorMod('revisar.cjs');
  if (limpio(args.ruta)) { const f = path.resolve(limpio(args.ruta)); if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw new Error(`No encuentro el vídeo «${f}».`); return f; }
  const v = limpio(args.video) ? C.buscarVideo(limpio(args.video), C.raiz()) : canalActivo(); if (!v) throw new Error(limpio(args.video) ? `No encuentro «${args.video}» en el canal. Hay: ${C.listarVideos(C.raiz()).map(x => x.nombre).join(', ') || 'nada'}.` : 'Di qué vídeo: «video» (el nombre de su carpeta en el canal) o «ruta».');
  const dir = path.join(v.ruta, C.SUBCARPETAS.final), l = RV.finales(appRaiz(), dir), q = sinTildes(limpio(args.archivo)), f = q ? l.find(x => sinTildes(x.archivo).includes(q)) : l[0];
  if (!f) throw new Error(l.length ? `En «03 Final» de ${v.nombre} no está «${args.archivo}». Hay: ${l.map(x => x.archivo).join(', ')}.` : `No hay ningún vídeo en «03 Final» de ${v.nombre}: hay que exportarlo antes.`);
  return path.join(dir, f.archivo);
}
async function revisarVideo(args) {
  const RV = servidorMod('revisar.cjs'), file = videoFinal(args), id = RV.idDe(file), opc = { version: whisperLib().VERSION || 1 }; let r = null, j = REVISIONES.get(id);
  if (!args.rehacer || (j && !j.fin)) { try { r = RV.informe(appRaiz(), id, opc); } catch (e) { /* sin revisar */ } }
  if (!r) {
    if (!j || (j.fin && (args.rehacer || j.error))) {
      const yo = { p: 0, m: '' }; REVISIONES.set(id, yo); j = yo;
      yo.promesa = RV.revisar(appRaiz(), file, { onProgreso: (p, m) => { yo.p = p; if (m) yo.m = m; } }).then(() => {}, e => { yo.error = e; }).then(() => { yo.fin = Date.now(); });
    }
    await Promise.race([j.promesa, new Promise(s => setTimeout(s, ESPERA_TRANSCRIPCION()))]);
    if (!j.fin) return `Revisando «${path.basename(file)}»: ${Math.round(j.p * 100)} % (${j.m}). Vuelve a llamar a revisar_video con los mismos datos${args.rehacer ? ', sin «rehacer»' : ''} para ver cómo va.`;
    if (j.error) { REVISIONES.delete(id); throw j.error; }
    r = RV.informe(appRaiz(), id, opc);
  }
  const a = r.arranque, S = r.resumen, linea = x => `- ${x.a - x.de > r.dur * .6 ? 'Todo el vídeo' : mmss(x.de)} · ${x.titulo}. ${x.detalle}`, de = n => r.avisos.filter(x => x.nivel === n);
  const out = [`Revisión de «${r.nombre}» (${mmss(r.dur)}, ${r.w}×${r.h}, ${r.fps.toFixed(2)} fps${S.lufs === null ? '' : `, ${S.lufs} LUFS`})`, '', `## Arreglar (${S.arreglar})`, ...(de('arreglar').map(linea)), ...(S.arreglar ? [] : ['Nada.']), '', `## Mirar (${S.mirar})`, ...(de('mirar').map(linea)), ...(S.mirar ? [] : ['Nada.']),
    '', '## El arranque (0:00–0:30)', `Imagen nueva ${a.cambios} veces (${a.referencia.nombre}, su mejor arranque: ${a.referencia.cambios}); lo más largo sin cambiar, ${s1(a.seguido)} s (${a.referencia.nombre}: ${a.referencia.seguido} s). Primer rótulo: ${a.rotulo === null ? 'ninguno en el primer minuto' : mmss(a.rotulo)}.`,
    r.frases ? 'Lo que se dice hasta 0:45:\n' + (r.frases.filter(f => f.de < 45).map(f => `  ${mmss(f.de)} ${f.texto}`).join('\n') || '  Nada.') : `⚠ Sin transcribir: no se ha mirado la voz, lo privado ni el final. transcribir_medio({ "ruta": "${r.archivo.replace(/\\/g, '\\\\')}" }) y vuelve a llamar.`,
    ...(r.rotulos.length ? ['', '## Rótulos leídos (repasa la ortografía; el lector confunde alguna letra)', ...r.rotulos.map(x => `- ${mmss(x.de)} ${x.texto.replace(/\n/g, ' · ')}`)] : r.leidos ? ['', 'No hay rótulos.'] : ['', '⚠ No se han podido leer los rótulos en este ordenador.'])].join('\n');
  if (!args.hoja || !r.minis) return out;
  const n = Math.min(15, r.minis), work = workDir();
  try { const image = await frameSheet(work, Array.from({ length: n }, (_, i) => ({ file: path.join(appRaiz(), r.min, `${String(i + 1).padStart(4, '0')}.jpg`), t: 0, label: `${i * r.cadaMini} s` })), { ...sheetLayout(n), jpg: true }); return { content: [{ type: 'image', data: image, mimeType: 'image/jpeg' }, { type: 'text', text: out }] }; } finally { fs.rmSync(work.dir, { recursive: true, force: true }); }
}
/** un tramo ya resuelto, tal como se pidió (para cambiar solo los ganchos o solo los bloques) */
const deVuelta = t => ({ ...t.pide, ...(t.fuera ? { fuera: true } : {}) });
const DE_QUE_VIDEO = { video: { type: 'string', description: 'El vídeo: el nombre de su carpeta en el canal, entero o parte («portugal»). Sin él, el vídeo activo.' }, carpeta: { type: 'string', description: 'En vez de «video»: la ruta de la carpeta de los brutos.' } };
TOOLS.push({ name: 'separar_brutos', description: 'Separa los vídeos brutos de una salida en planos y los agrupa: hablando a cámara, voz sobre paisaje, plano fijo, en movimiento o {{autor}} sin hablar. Unos 45 s por cada 40 min de vídeo, sin internet; si no acaba, devuelve el avance y se vuelve a llamar igual. Los brutos solo se leen. {{autor}} lo ve y lo corrige en la pestaña Brutos de la app. Para saber cuándo habla hace falta la transcripción (transcribir_carpeta). Ver guia_beagu_studio({"seccion":"brutos"}).', inputSchema: { type: 'object', properties: { ...DE_QUE_VIDEO,
  rehacer: { type: 'boolean', description: 'true: vuelve a medir también los que ya estaban (lo que {{autor}} corrigió se queda).' }, cancelar: { type: 'boolean', description: 'true: para la separación en marcha.' } }, required: [] } });
TOOLS.push({ name: 'leer_brutos', description: 'Lee los planos separados de unos brutos: identificador, grupo, segundos, lo que se dice (con las tomas falsas marcadas), los favoritos de {{autor}} (★) y los avisos de privacidad. Con "hoja":true añade una imagen con la miniatura de cada plano (hasta 30). Es lo que hay que leer antes de guion_de_montaje.', inputSchema: { type: 'object', properties: { ...DE_QUE_VIDEO,
  clip: { type: 'string', description: 'Solo un vídeo: "172".' }, tipo: { type: 'string', enum: ['camara', 'voz', 'fijo', 'movimiento', 'sinhablar'], description: 'Solo un grupo.' }, favoritos: { type: 'boolean', description: 'true: solo los favoritos de {{autor}}.' },
  texto: { type: 'string', description: 'Solo los planos donde se dice esto.' }, hoja: { type: 'boolean', description: 'true: además, una imagen con las miniaturas (para ver qué se ve en los recursos).' }, descartados: { type: 'boolean', description: 'true: los que {{autor}} ha descartado.' } }, required: [] } });
TOOLS.push({ name: 'guion_de_montaje', description: 'Propone el guion de montaje de un vídeo largo a partir de sus brutos separados: tres ganchos (los primeros 15–25 s; {{autor}} elige uno viéndolos en la app) y los bloques. Cada tramo se da con la frase que dice {{autor}} y la herramienta busca los segundos exactos, quita tomas falsas y pausas y avisa si el arranque es lento, falta imagen o hay algo privado. No monta ni exporta nada. Sin "ganchos" ni "bloques" devuelve el guion guardado y cuál ha elegido. Lee antes guia_beagu_studio({"seccion":"brutos"}).', inputSchema: { type: 'object', properties: { ...DE_QUE_VIDEO,
  titulo: { type: 'string', description: 'Título del vídeo.' },
  ganchos: { type: 'array', items: { type: 'object' }, description: 'Hasta tres: [{ "titulo", "porque" (una frase para {{autor}}), "tramos": [ … ] }].' },
  bloques: { type: 'array', items: { type: 'object' }, description: '[{ "titulo", "nota"?, "tramos": [ … ] }]. Tramo: { "clip":"172", "frase":"Ya han pasado … la operación" } o { "plano":"173@180", "seg":3 } o { "clip","de","a" }, y opcional: "encima" (recursos: ["177@0", { "plano":"173@555", "seg":3, "en":2 }]), "rotulo", "efecto" (acercar | alejar | golpe; en un recurso, acercar o alejar), "transicion" (fundido | negro | destello | zoom | latigazo | empuje | barrido | circulo), "nota", "entero":true (sin quitar pausas ni tomas falsas).' },
  notas: { type: 'string', description: 'Lo que {{autor}} debe saber del guion, en dos o tres frases.' }, previsualizar: { type: 'boolean', description: 'true: solo lo comprueba, sin guardarlo.' },
  davinci: { type: 'boolean', description: 'true (solo si {{autor}} lo pide): deja el guion guardado preparado para montarse en DaVinci, con cortes, recursos, acercamientos, transiciones y rótulos. {{autor}} lo lanza con un clic en el menú de DaVinci.' } }, required: [] } });
TOOLS.push({ name: 'revisar_video', description: 'Revisa un vídeo YA TERMINADO antes de publicarlo: el arranque, huecos en negro, rótulos que no da tiempo a leer, se pisan, tapan la cara o tienen la letra pequeña, el volumen, la voz floja, lo privado y el final. Da cada aviso con su minuto, lo que se dice en los primeros 45 s y todos los rótulos leídos (repasa tú la ortografía). No cambia el vídeo. Alrededor de un minuto por cada diez de vídeo, sin internet; si no acaba, devuelve el avance y se vuelve a llamar igual. {{autor}} ve lo mismo en Brutos › Revisar el final. Ver guia_beagu_studio({"seccion":"brutos"}).', inputSchema: { type: 'object', properties: {
  video: { type: 'string', description: 'El vídeo: el nombre de su carpeta en el canal, entero o parte («pesca»). Coge el más nuevo de «03 Final». Sin él, el vídeo activo.' }, archivo: { type: 'string', description: 'Solo si hay varios en «03 Final»: el nombre del archivo, entero o parte.' }, ruta: { type: 'string', description: 'En vez de «video»: la ruta completa de un vídeo.' },
  hoja: { type: 'boolean', description: 'true: además, una imagen con el arranque (un fotograma cada 2 s de los primeros 30), para juzgar el gancho.' }, rehacer: { type: 'boolean', description: 'true: lo mide otra vez aunque ya esté.' } }, required: [] } });
GUIDE_SECTIONS.push('brutos');
GUIDE.capas += '\n\nTransición entre dos vídeos o fotos seguidos de la misma pista: en el que ENTRA, "trans":{"tipo":"fundido","dur":0.5}. Tipos: fundido (paso del tiempo), negro (cambio de día o tema), destello (momento fuerte), zoom, latigazo, empuje, barrido, circulo. No cambia los tiempos ni el sonido. Con editar_animacion se pone o se quita ("trans":null). Pocas: solo al cambiar de sitio, de hora o de tema; lo demás, corte seco.';
GUIDE.shorts += '\n\nTransiciones: en un tramo, "transicion":"zoom" (o {"tipo","dur"}) dice cómo entra. Solo en crear_short_proyecto: la pinta la app y {{autor}} la cambia con un clic en el corte; montar_short corta en seco y lo avisa. En un short, una o dos como mucho.';
GUIDE.brutos = `## Montador: de los brutos al guion (separar_brutos, leer_brutos, guion_de_montaje)
{{autor}} graba, elige y da el visto bueno; Claude separa, propone y ordena. No monta ni exporta nada por su cuenta.

1. separar_brutos({"video":"…"}) y, si avisa de que faltan, transcribir_carpeta de esa carpeta (los planos se recalculan solos).
2. leer_brutos({"video":"…"}): todo lo que se dice, por planos. Los recursos (fijo, movimiento) no tienen texto: míralos con "tipo":"fijo","hoja":true antes de usarlos.
3. guion_de_montaje con tres ganchos DISTINTOS y los bloques. Lee los avisos, corrige y vuelve a mandarlo. Después, {{autor}} elige en la app: guion_de_montaje sin ganchos ni bloques dice cuál.
4. Solo si lo pide: guion_de_montaje({"davinci":true}) lo deja preparado para DaVinci (o el botón «Montar en DaVinci»). Él lo lanza con Workspace › Scripts › Beagu Studio y le sale montado, para retocarlo.
5. Con el vídeo ya exportado en «03 Final»: revisar_video({"video":"…","hoja":true}). Di primero lo de «Arreglar», con el minuto. Lo que la máquina no ve lo juzgas tú con la frase de los primeros 45 s y la hoja: si la primera frase tiene algo en juego y si se entiende sin contexto, dónde es y cuánto cuesta, y las faltas de los rótulos.

### Tramos
{ "clip":"172", "frase":"Ya han pasado más o menos unos tres meses … desde la operación" }: copia la frase tal como sale en leer_brutos; «…» es todo lo que haya en medio. Se quitan solas las tomas falsas y las pausas.
{ "plano":"173@180", "seg":3 }: un recurso, por su mejor trozo. En "encima" tapa la imagen mientras se oye la voz.
Los favoritos (★) de {{autor}} van sí o sí. Nada marcado como PRIVADO.
"efecto": "acercar" o "alejar" es un zoom lento (va a la cara si sale alguien): en paisajes quietos y en frases que pesan, no en tomas andando. "golpe": acercamiento de golpe en cada corte; tapa los saltos cuando se quitan pausas.
"rotulo": hasta unas 60 letras; el « · » separa las dos líneas.

### El gancho (0:00–0:25): lo que han enseñado sus propios vídeos
- La gente se va en los primeros 30 s; después la curva cae despacio. Es donde más se gana.
- La primera frase tiene algo en juego y se entiende sin contexto («me jodería tener que darme la vuelta»). Sin saludar, sin presentar el canal, sin explicar el aparcamiento.
- Imagen nueva cada 2 s más o menos: recursos cortos encima de la voz.
- Si en el vídeo pasa algo fuerte (el pez, la caída, la cabra), se anuncia aquí sin enseñar cómo acaba.
- Antes del 0:45: dónde es, cuántos km y cuánto desnivel, en un rótulo o un mapa.
- Los tres, por caminos distintos: 1) la duda o el riesgo, 2) el momento más fuerte, 3) la pregunta práctica que alguien buscaría.

### Los bloques
- Orden de la salida, salvo el gancho. Cada bloque, una idea; lo que se repite, una sola vez. Las bromas cortas se quedan: el canal es natural.
- Un plano largo cuando cuenta algo no pasa nada: medido en cinco vídeos suyos, después del primer minuto no pierde más gente. Recurso encima si pasa de un minuto o si lo que dice pide verse. Transición solo al cambiar de sitio o de hora; lo demás, corte seco. "golpe" para tapar un corte cuando habla, no en todos.
- Rótulo solo si da un dato que no se dice o que conviene recordar. Las cifras, las del GPX (leer_gpx).

### Antes de grabar
No le gustan los guiones cerrados. Dale 4 o 5 puntos por bloque, para leer en el móvil, y la lista de planos que suelen faltar: llegar andando hacia la cámara, las botas, el cartel de la ruta, el reloj con los km, un paisaje quieto de 10 s en cada parada, algo que se mueva (agua, nubes, animales) y la frase del gancho dicha allí mismo, en el momento de la duda.`;
/* ===== fin de la Fase P ===== */
/* ---------- Fase O.9: leer, ver y editar cualquier proyecto (F-30), explorar_videos (F-31) y shorts por lotes (F-10) ---------- */
/* F-30: la app deja en app/copias/ una copia de TODOS los proyectos (K.6, cada pocos minutos con cambios). De ahí se lee cualquier proyecto, también los del usuario. */
const copiasDir = () => path.join(appDir(), 'app', 'copias');
const RE_COPIA = /^(\d{4}-\d{2}-\d{2}_\d{4})\.json$/;
/** la copia más reciente que se pueda leer: { nombre, fecha (ms), proyectos: [registros] } o null */
function copiaReciente() {
  let nombres = []; try { nombres = fs.readdirSync(copiasDir()).filter(f => RE_COPIA.test(f)).sort().reverse(); } catch (e) { /* aún no hay copias */ }
  for (const f of nombres.slice(0, 5)) {
    const j = readJson(path.join(copiasDir(), f), null);
    if (j && Array.isArray(j.proyectos)) return { nombre: f.slice(0, -5), fecha: Date.parse(j.fecha) || fs.statSync(path.join(copiasDir(), f)).mtimeMs, proyectos: j.proyectos };
  }
  return null;
}
const nombreFecha = ms => { const d = new Date(ms), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
/** el proyecto `nombre` (y `tipo`: animacion | miniatura; sin él, en cualquiera) de la última copia: { rec, copia, motion, varios } */
function proyectoDeCopia(nombre, tipo) {
  nombre = String(nombre || '').trim(); if (!nombre) throw new Error('Falta «nombre».');
  const copia = copiaReciente();
  if (!copia) throw new Error('Todavía no hay copias de seguridad en app/copias/ (las hace Beagu Studio abierto con su servidor de Node, unos minutos después de cada cambio). Ábrelo con su icono y espera unos minutos.');
  const kind = tipo === 'miniatura' ? 'thumb' : tipo === 'animacion' ? 'motion' : null;
  const lista = copia.proyectos.filter(r => r && r.doc && typeof r.name === 'string' && (!kind || r.kind === kind)).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const n = sinTildes(nombre);
  let hit = lista.filter(r => r.name === nombre);
  if (!hit.length) hit = lista.filter(r => sinTildes(r.name) === n);
  if (!hit.length) { const parecidos = lista.filter(r => sinTildes(r.name).includes(n)); if (parecidos.length === 1) hit = parecidos; }
  if (!hit.length) throw new Error(`No hay ningún proyecto «${nombre}» en la copia del ${nombreFecha(copia.fecha)}. Hay: ${lista.slice(0, 25).map(r => `«${r.name}» (${r.kind === 'thumb' ? 'miniatura' : 'animación'})`).join(', ') || 'ninguno'}${lista.length > 25 ? ` y ${lista.length - 25} más` : ''}.`);
  const rec = hit.find(r => r.kind === 'motion') || hit[0];
  return { rec, copia, motion: rec.kind !== 'thumb', varios: hit.length };
}
/** nombre aproximado con que la app llama a una capa (layerLabel): vale para nombrarla en editar_animacion; el número es siempre exacto */
function etiquetaCapa(L, doc) {
  if (L.name) return String(L.name);
  const m = (doc.media || []).find(x => x.id === L.src);
  if (L.type === 'text') return (String(L.text || 'Texto').split('\n')[0].slice(0, 26)) || 'Texto';
  if (L.type === 'subtitulos') return 'Subtítulos';
  if (L.type === 'video' || L.type === 'audio') return String((m && (m.name || m.file)) || L.file || (L.type === 'video' ? 'Vídeo' : 'Audio')).slice(0, 34);
  if (L.type === 'image') return L.src ? 'Imagen' : 'Hueco para foto';
  if (L.type === 'fases' || L.type === 'tabla') return String(L.title || (L.type === 'fases' ? 'Fases' : 'Tabla de ejercicios')).slice(0, 26);
  return L.type === 'shape' ? String(L.shape || 'Forma') : String(L.type);
}
/** las capas de un documento como las lista listar_proyectos: { i, tipo, nombre, start?, end?, pista? } */
function capasDeDoc(doc) {
  const motion = Array.isArray(doc.tracks) || (doc.layers || []).some(L => L && L.start !== undefined);
  return (doc.layers || []).map((L, i) => {
    const pista = motion && L.track && (doc.tracks || []).find(t => t.id === L.track);
    return { i, tipo: L.type, nombre: etiquetaCapa(L, doc), ...(motion ? { start: L.start, end: L.end, ...(pista ? { pista: pista.name } : {}) } : {}) };
  });
}
const lineaCapa = L => `${L.i} ${L.tipo} «${L.nombre}»${L.pista ? ` [${L.pista}]` : ''}${L.start !== undefined ? ` ${secs(L.start)}–${secs(L.end)} s` : ''}`;
/** el documento sin lo que pesa y no sirve para leerlo: miniatura, imágenes incrustadas, listas largas de números */
function compactarDoc(v) {
  if (typeof v === 'string') return v.startsWith('data:') ? `«datos incrustados, ${v.length} caracteres»` : v.length > 400 ? `${v.slice(0, 400)}… («${v.length} caracteres»)` : v;
  if (Array.isArray(v)) {
    if (v.length > 60 && v.every(x => typeof x === 'number')) return `«${v.length} números»`;
    const a = v.slice(0, 120).map(compactarDoc); if (v.length > 120) a.push(`«… y ${v.length - 120} más»`); return a;
  }
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) if (k !== 'thumb') o[k] = compactarDoc(v[k]); return o; }
  return v;
}
const MAX_LEER = 40000;
/** leer_proyecto({ nombre, tipo?, capa? }): el documento compacto del proyecto, tal como está en la última copia */
function leerProyecto(args) {
  const { rec, copia, motion, varios } = proyectoDeCopia(args.nombre, args.tipo), doc = rec.doc, capas = capasDeDoc(doc);
  const enLista = ((readProjects() || {}).proyectos || []).find(p => p.nombre === rec.name && p.tipo === (motion ? 'animacion' : 'miniatura'));
  const antes = enLista && Date.parse(enLista.actualizado) > copia.fecha + 60000;
  const cab = `«${rec.name}» (${motion ? 'animación' : 'miniatura'}, ${rec.claude ? 'creada por Claude' : 'hecha a mano'}; cambiada ${nombreFecha(rec.updated || 0)}). Leída de la copia de seguridad ${copia.nombre} (hace ${Math.max(0, Math.round((Date.now() - copia.fecha) / 60000))} min).`
    + (antes ? `\nOJO: la app ha cambiado este proyecto (${nombreFecha(Date.parse(enLista.actualizado))}) después de esa copia: lo último no está aquí.` : '')
    + (varios > 1 ? `\nHay ${varios} proyectos con ese nombre: es el más reciente.` : '');
  if (args.capa !== undefined && args.capa !== null && args.capa !== '') {
    const ref = typeof args.capa === 'number' || /^\d+$/.test(String(args.capa)) ? [capas[+args.capa]].filter(Boolean) : capas.filter(c => c.nombre.toLowerCase() === String(args.capa).toLowerCase());
    if (!ref.length) throw new Error(`No hay ninguna capa «${args.capa}» en «${rec.name}». Capas:\n${capas.map(lineaCapa).join('\n')}`);
    return `${cab}\nCapa${ref.length > 1 ? 's' : ''} «${args.capa}»:\n${ref.map(c => JSON.stringify(compactarDoc(doc.layers[c.i]))).join('\n')}`;
  }
  const { layers, ...escena } = doc, completo = JSON.stringify(compactarDoc(doc));
  const cuerpo = completo.length <= MAX_LEER ? `Documento (compacto):\n${completo}` : `El documento es muy largo (${completo.length} caracteres): aquí solo la escena; pide una capa con leer_proyecto({"nombre":…,"capa":<número o nombre>}).\nEscena:\n${JSON.stringify(compactarDoc(escena))}`;
  return `${cab}\nCapas (${capas.length}; el número es el de editar_animacion, 0 = la de más atrás):\n${capas.map(lineaCapa).join('\n') || '(ninguna)'}\n${cuerpo}\n`
    + 'Editar: editar_animacion({"nombre":…}) también vale para este proyecto; si lo hizo {{autor}}, la app guarda antes una copia de seguridad. Ver: ver_proyecto.';
}
/** ver_proyecto({ nombre, tipo?, tiempos? }): lo pinta con el motor de ver_escena a partir de la copia */
async function verProyecto(args) {
  const { rec, copia, motion } = proyectoDeCopia(args.nombre, args.tipo), doc = rec.doc;
  const sinImagen = (doc.layers || []).filter(L => L && (L.type === 'image' || L.type === 'video')).length;
  const r = await preview({ escena: doc, tipo: motion ? 'animacion' : 'miniatura', tiempos: args.tiempos, sinComprobar: true });
  return { content: [
    { type: 'image', data: r.image, mimeType: 'image/jpeg' },
    { type: 'text', text: withWarnings(`«${rec.name}» (${motion ? 'animación' : 'miniatura'}), pintado con el motor de Beagu Studio desde la copia ${copia.nombre}: ${r.capas} capas${r.dur ? `, ${String(r.dur).replace('.', ',')} s` : ''}. Cada fotograma lleva su segundo en la esquina.`,
      sinImagen ? [`${sinImagen} capa${sinImagen === 1 ? '' : 's'} de foto o vídeo: esas imágenes viven en el navegador o en medios/ y esta vista no las carga (salen vacías); el resto sí se ve como en la app.`] : []) },
  ] };
}

/* F-31: explorar_videos. Solo lee, y solo dentro de las carpetas de BEAGU_VIDEOS_DIR (varias separadas por «;»; por defecto, la carpeta de vídeos de los ajustes). */
function carpetasVideos() {
  const raw = String(process.env.BEAGU_VIDEOS_DIR || '').split(';').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  // sin BEAGU_VIDEOS_DIR: la carpeta de los vídeos y las otras que haya en los ajustes
  const mas = (Array.isArray(ajustes().otrasCarpetas) ? ajustes().otrasCarpetas : []).map(String).filter(d => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } });
  const lista = raw.length ? raw : (() => { try { const c = canalLib().raiz(); return canalLib().existe(c) ? [c, ...mas] : mas; } catch (e) { return mas; } })();
  return [...new Set(lista.map(d => path.resolve(d)))];
}
const dentroDe = (dir, f) => { const a = path.resolve(f).toLowerCase(), b = path.resolve(dir).toLowerCase(); return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep); };
function videosDe(dir, prof, out = []) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of ents) {
    const f = path.join(dir, e.name);
    if (e.isDirectory() && prof > 0) videosDe(f, prof - 1, out);
    else if (e.isFile() && VIDEO_EXT.includes(path.extname(e.name).toLowerCase())) out.push(f);
  }
  return out;
}
/** ¿está transcrito? la caché de Whisper de la app (medios/transcripciones) o un .srt/.vtt/.sbv/.txt junto al vídeo; 'no' si ninguno */
function transcritoDe(file, st, cabeceras) {
  const mismo = c => c.archivo && path.resolve(c.archivo).toLowerCase() === file.toLowerCase() && (c.tam === undefined || (c.tam === st.size && c.mtime === Math.round(st.mtimeMs)));
  const cache = cabeceras.filter(mismo);
  if (cache.length) { const a = Math.min(...cache.map(c => c.desde || 0)), b = Math.max(...cache.map(c => (c.desde || 0) + (c.duracion || 0))); return `Whisper (${mmss(a)}–${mmss(b)})`; }
  const base = file.slice(0, -path.extname(file).length), junto = ['.srt', '.vtt', '.sbv', '.txt'].find(e => fs.existsSync(base + e));
  return junto ? `sí (${junto} junto al vídeo)` : 'no';
}
function cabecerasTranscripciones() {
  try {
    const T = transLib(), dir = T.dirDe(path.join(appDir(), 'app'));
    return fs.readdirSync(dir).filter(n => /-[0-9a-f]{10}\.json$/.test(n)).map(n => T.cabecera(path.join(dir, n))).filter(Boolean);
  } catch (e) { return []; }
}
async function explorarVideos(args) {
  const dirs = carpetasVideos();
  if (!dirs.length) throw new Error('No hay carpetas de vídeos configuradas: indícalas con la variable BEAGU_VIDEOS_DIR (varias separadas por «;»), p. ej. D:\\Videos.');
  let raices = dirs;
  if (args.carpeta) {
    const c = path.resolve(String(args.carpeta).trim().replace(/^["']|["']$/g, ''));
    if (!dirs.some(d => dentroDe(d, c))) throw new Error(`«${c}» no está en las carpetas permitidas (${dirs.join('; ')}). Solo se exploran esas y lo que hay dentro.`);
    let st; try { st = fs.statSync(c); } catch (e) { throw new Error(`No existe la carpeta «${c}».`); }
    if (!st.isDirectory()) throw new Error(`«${c}» no es una carpeta.`);
    raices = [c];
  }
  const prof = Math.min(6, Math.max(0, Number.isFinite(+args.profundidad) ? +args.profundidad : 4)), limite = Math.min(200, Math.max(1, Math.round(+args.limite) || 60));
  const q = args.texto ? sinTildes(String(args.texto)) : '';
  let archivos = [...new Set(raices.flatMap(d => videosDe(d, prof)))];
  if (q) archivos = archivos.filter(f => sinTildes(f).includes(q));
  const info = archivos.map(f => { try { return { f, st: fs.statSync(f) }; } catch (e) { return null; } }).filter(Boolean).sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
  const total = info.length, cab = cabecerasTranscripciones(), filas = [], hechos = info.slice(0, limite);
  for (let i = 0; i < hechos.length; i += 4) {
    await Promise.all(hechos.slice(i, i + 4).map(async ({ f, st }) => {
      let v = null; try { v = await probeVideo(f); } catch (e) { /* ilegible: sale sin datos */ }
      filas.push({ f, st, v, tr: transcritoDe(path.resolve(f).toLowerCase(), st, cab) });
    }));
  }
  filas.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
  const lineas = filas.map(({ f, st, v, tr }) => v
    ? `- ${f}\n  ${mmss(v.dur)} · ${v.w}×${v.h}${v.h > v.w ? ' VERTICAL' : ''} · ${Math.round(v.fps * 100) / 100} fps · ${nombreFecha(st.mtimeMs)} · ${(st.size / 1048576).toFixed(0)} MB · ${v.hdr ? 'HDR' : 'SDR'} · ${v.audio ? 'con sonido' : 'sin sonido'} · transcrito: ${tr}`
    : `- ${f}\n  (no se ha podido leer con ffprobe) · ${nombreFecha(st.mtimeMs)} · ${(st.size / 1048576).toFixed(0)} MB · transcrito: ${tr}`);
  return `Vídeos${q ? ` con «${args.texto}»` : ''} en ${raices.join('; ')} (de más nuevo a más viejo): ${total}${total > hechos.length ? `, se muestran ${hechos.length}; sube «limite» o afina con «carpeta» o «texto»` : ''}.\n${lineas.join('\n') || '(ninguno)'}\n`
    + 'Usa la ruta completa en analizar_video, transcribir_medio, montar_short, sacar_fotogramas…';
}

/** la herramienta, con el nombre de quien usa la app en lo que contesta (también en los errores) */
function callTool(name, args) {
  const mal = e => { if (e && typeof e.message === 'string') e.message = conAutor(e.message); throw e; };
  try { const r = llamar(name, args); return r && typeof r.then === 'function' ? r.then(conAutor, mal) : conAutor(r); } catch (e) { return mal(e); }
}
function llamar(name, args) {
  args = args || {};
  if (name === 'guia_beagu_studio') {
    const sec = GUIDE_SECTIONS.includes(args.seccion) ? args.seccion : 'resumen';
    const lib = readLibrary(), libLine = lib.length ? lib.map(it => `${it.id} (${it.tipo})`).join(', ') : 'vacía';
    return GUIDE[sec] + (sec === 'resumen' || sec === 'todo' || sec === 'biblioteca' ? `\n\nBiblioteca ahora: ${libLine}.${lib.length ? ' Detalles y uso: listar_elementos.' : ''}` : '')
      + (args.seccion && !GUIDE_SECTIONS.includes(args.seccion) ? `\n\n(No hay sección «${args.seccion}». Secciones: ${GUIDE_SECTIONS.join(', ')}.)` : '');
  }
  if (name === 'editar_animacion') return editProject(args);
  if (name === 'subtitular_pista') return editProject({ nombre: args.nombre, tipo: 'animacion', subtitular_pista: args.pista, idioma: args.idioma });
  if (name === 'crear_animacion' || name === 'crear_miniatura') {
    const motion = name === 'crear_animacion';
    let escena = args.escena;
    if (typeof escena === 'string') { try { escena = JSON.parse(escena); } catch (e) { throw new Error('«escena» no es un JSON válido.'); } }
    const errs = [];
    if (!escena || typeof escena !== 'object') errs.push('«escena» tiene que ser un objeto.');
    else if (!Array.isArray(escena.layers) || !escena.layers.length) errs.push('«escena.layers» tiene que ser una lista con al menos una capa.');
    else if (escena.layers.length > 200) errs.push('Máximo 200 capas.');
    else {
      if (motion) { // vídeos y audios de app/medios: «src» puede ser la ruta «medios/…» y se registra sola en «media»
        const pm = prepareMedia(escena.layers, escena.media); escena = { ...escena, layers: pm.layers, ...(pm.media.length ? { media: pm.media } : {}) };
        errs.push(...checkMediaList(pm.media));
      }
      if (motion) escena = { ...escena, layers: prepararRutas(escena.layers, errs) }; // capas «ruta»: puntos del .gpx dentro de la capa
      if (!motion) escena = { ...escena, layers: prepararFotos(escena.layers, errs) }; // fotogramas de sacar_fotogramas como foto real
      errs.push(...checkLayers(escena.layers, { motion, items: readLibrary(), media: motion ? (escena.media || []) : undefined }));
    }
    const vr = motion ? { lista: [], errs: [], avisos: [] } : checkVariantes(args.variantes);
    errs.push(...vr.errs);
    if (errs.length) throw new Error('La escena tiene errores:\n- ' + errs.join('\n- '));
    escena = { ...escena, layers: marcaPorDefecto(escena.layers) }; // Fase G: lo que no se indica, con la marca
    const nombre = String(args.nombre || (motion ? 'Animación de Claude' : 'Miniatura de Claude')).slice(0, 80), carpeta = carpetaGaleria(args.carpeta);
    const { dir } = writeInbox(motion ? 'animacion' : 'miniatura', nombre, escena, { ...(vr.lista.length ? { variantes: vr.lista } : {}), ...(carpeta ? { carpeta } : {}) });
    return withWarnings(`Hecho: «${nombre}» enviada a Beagu Studio (${dir})${enCarpeta(carpeta)}${vr.lista.length ? `, con ${vr.lista.length} variante${vr.lista.length === 1 ? '' : 's'} (${['B', 'C'].slice(0, vr.lista.length).join(' y ')}) para «Probar y comparar»` : ''}. Si la app está abierta aparece en unos segundos (aviso con «Abrir») y queda guardada en «${motion ? 'Mis animaciones' : 'Mis miniaturas'}»; si no, la próxima vez que se abra. Si Claude ya había creado una con este nombre, la sustituye.`, [...lintScene(escena, motion), ...vr.avisos]);
  }
  if (name === 'crear_elemento') {
    const { id, actualizado, avisos } = createElement(args);
    const it = findElement(readLibrary(), id);
    return withWarnings(`${actualizado ? 'Actualizado' : 'Guardado'} en la biblioteca: «${it.data.nombre}» (${it.tipo}, id "${id}"). {{autor}} lo verá en la app en unos segundos (${it.tipo === 'icono' ? 'menú Sticker' : it.tipo === 'forma' ? 'menú Forma' : it.data.para === 'miniatura' ? 'menú Elementos de Miniaturas' : 'menú Elementos rápidos del Lienzo libre' + (it.data.para === 'ambos' ? ' y Elementos de Miniaturas' : '')}).\nUso en una escena → ${usage(it)}\nCompruébalo con ver_escena({"elemento":"${id}"}).`, avisos);
  }
  if (name === 'listar_elementos') return libraryText();
  if (name === 'listar_proyectos') return projectsText();
  if (name === 'leer_proyecto') return leerProyecto(args);
  if (name === 'ver_proyecto') return verProyecto(args);
  if (name === 'explorar_videos') return explorarVideos(args);
  if (name === 'ordenar_carpetas') return ordenarCarpetas(args);
  if (name === 'borrar_proyecto') {
    const nombre = String(args.nombre || '').slice(0, 80); if (!nombre.trim()) throw new Error('Falta «nombre».');
    const modulo = args.tipo === 'miniatura' ? 'miniatura' : 'animacion';
    writeInbox('borrar', nombre, null, { modulo });
    return `Orden enviada: la app borrará «${nombre}» (${modulo}) si la creó Claude, en cuanto esté abierta.`;
  }
  if (name === 'ver_escena') {
    if (args.escena && typeof args.escena === 'object' && Array.isArray(args.escena.layers) && args.tipo !== 'miniatura') { const er = []; args = { ...args, escena: { ...args.escena, layers: prepararRutas(args.escena.layers, er) } }; if (er.length) throw new Error('La escena tiene errores:\n- ' + er.join('\n- ')); }
    const avisos = !args.elemento && args.escena && typeof args.escena === 'object' ? lintScene(args.escena, args.tipo !== 'miniatura') : [];
    return preview(args).then(r => ({ content: [
      { type: 'image', data: r.image, mimeType: 'image/jpeg' },
      { type: 'text', text: withWarnings(`Vista previa con el motor de Beagu Studio: ${r.capas} capas${r.dur ? `, ${String(r.dur).replace('.', ',')} s` : ''}. Cada fotograma lleva su segundo en la esquina.`, avisos) },
    ] }));
  }
  if (name === 'exportar_miniatura') return exportMiniatura(args);
  if (name === 'exportar_animacion') return exportarAnimacion(args);
  if (name === 'separar_brutos') return separarBrutos(args);
  if (name === 'leer_brutos') return leerBrutos(args);
  if (name === 'guion_de_montaje') return guionDeMontaje(args);
  if (name === 'revisar_video') return revisarVideo(args);
  if (name === 'sacar_fotogramas') return sacarFotogramas(args);
  if (name === 'leer_gpx') return leerGpx(args);
  if (name === 'kit_de_marca') return kitDeMarca(args);
  if (name === 'analizar_video') return analyzeVideo(args);
  if (name === 'transcribir_medio') return transcribeMedia(args);
  if (name === 'buscar_en_transcripciones') return buscarEnTranscripciones(args);
  if (name === 'guardar_publicacion') return guardarPublicacion(args);
  if (name === 'guardar_srt') return guardarSrt(args);
  if (name === 'ver_short') return previewShort(args);
  if (name === 'montar_short') return buildShort(args);
  if (name === 'crear_short_proyecto') return buildShortProject(args);
  if (name === 'limpiar_tomas') return limpiarTomas(args);
  if (name === 'carpeta_video') return carpetaVideo(args);
  if (name === 'km_altitud') return kmAltitud(args);
  if (name === 'transcribir_carpeta') return transcribirCarpeta(args);
  if (name === 'borrar_elemento') { const el = deleteElement(args.nombre); return `Quitado de la biblioteca: «${el.data.nombre}» (${el.tipo}).`; }
  throw new Error('Herramienta desconocida: ' + name);
}

/* ---------- MCP por stdio (JSON-RPC, un mensaje por línea) ---------- */
function serve() {
  const send = msg => process.stdout.write(JSON.stringify(msg) + '\n');
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', line => {
    line = line.trim(); if (!line) return;
    let msg; try { msg = JSON.parse(line); } catch (e) { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const { id, method, params } = msg;
    if (id === undefined || id === null) return; // notificaciones
    try {
      if (method === 'initialize') return send({ jsonrpc: '2.0', id, result: { protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'beagu-studio', version: VERSION }, instructions: conAutor('Crea animaciones, miniaturas y elementos reutilizables dentro de Beagu Studio, y saca shorts verticales del vídeo final de {{autor}} con ffmpeg. Llama primero a guia_beagu_studio.') } });
      if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
      if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: conAutor(TOOLS) } });
      if (method === 'tools/call') {
        // callTool devuelve un texto, o una promesa de { content } (ver_escena y los shorts, con imagen)
        Promise.resolve().then(() => callTool(params && params.name, (params && params.arguments) || {}))
          .then(r => send({ jsonrpc: '2.0', id, result: typeof r === 'string' ? { content: [{ type: 'text', text: r }] } : r }))
          .catch(e => send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(e.message || e) }], isError: true } }));
        return;
      }
      if (method === 'resources/list') return send({ jsonrpc: '2.0', id, result: { resources: [] } });
      if (method === 'prompts/list') return send({ jsonrpc: '2.0', id, result: { prompts: [] } });
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } });
    } catch (e) { send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } }); }
  });
  process.stdin.on('end', () => process.exit(0));
}
// Siempre escucha: Claude Desktop puede cargar el archivo de forma que require.main no sea este módulo.
// Solo las pruebas, que lo importan para llamar a callTool, lo desactivan con esta variable.
if (!process.env.BEAGU_CONECTOR_PRUEBAS) serve();

// O.11: «video_carpeta» al final de las propiedades de las herramientas que guardan archivos
for (const n of ['montar_short', 'exportar_miniatura', 'guardar_publicacion', 'guardar_srt', 'sacar_fotogramas', 'exportar_animacion']) { const t = TOOLS.find(x => x.name === n); if (t) t.inputSchema.properties.video_carpeta = VIDEO_CARPETA; }
module.exports = { vozLimpiaFiltro, cadenaAudio, parseVoz, parseMusica, resolverMusica, musicaDir, findRnnn, puntuarGris, elegirFotogramas, candidatosFotogramas, prepararFotos, prepararRutas, leerGpx, checkLayers, sacarFotogramas, parseTiempo, fmtTiempo, armarPublicacion, guardarPublicacion, envolverLineas, trocearSub, generarCues, reglasSrt, textoSrt, aplicarTraducciones, guardarSrt, parseSbv, buscarEnTranscripciones, nombreMiniatura, checkVariantes, exportMiniatura, miniaturasDir, parseSilencios, pausasDePalabras, pausasDeVoz, cortarPausas, trocearTramo, quitarSilencios, buildShortProject, carpetaDelShort, frameFit, shortClips, shortProfile, parseSubEstilo, callTool, writeInbox, findAppDir, findBrowser, libId, createElement, checkCampos, deleteElement, readLibrary, TOOLS, findFfmpeg, parseSrt, findTranscript, shortWords, wordGroups, buildAss, cajaDeSujeto, bordesTocados, muestrasDeCajas, resumirSujeto, rutaDeSujeto, posicionEn, exprRuta, tramosCortados, textoSujeto, cropIn, frameGraph, detectorSujeto, SUJ };
Object.assign(module.exports, { carpetasVideos, servidorMod, transcripcionBuena, limpiarTomas, quitarTomas, transcribirCarpeta, kmAltitud, rotulosGpx, posicionesClips, avisosPrivacidad, bloquePrivacidad, textoTranscripcion, rutaDeClip, avisosDatos, bloqueDatos, bloopersDe, candidatosPorMomento, carasEnTiempos, destinoCanal, carpetaVideo, canalActivo, fijarActivo }); // Fase P (tests)

// O.9: lo que usan las pruebas de la fase (aparte, para no tocar la línea de arriba)
Object.assign(module.exports, { parseApoyos, compactarDoc, capasDeDoc, proyectoDeCopia, leerProyecto, explorarVideos, atShort, fotogramasMinimos });
Object.assign(module.exports, { kitMarca, kitDeMarca, marcaPorDefecto, marcaTexto, ttfMedidas, medidasMarca, fuentesDir, FONTS, APP_FONTS, SUB_MARCA }); // Fase G (tests)
Object.assign(module.exports, { tituloArribaShort, lugarShort, shortTextLayers, subtitulosComoLaApp, transcripcionDeCopia, lintFields }); // Fase G, conector 3.18.1 (tests)
Object.assign(module.exports, { idKitMarca, KIT_IA, KIT_CO, KITS_MARCA, SUB_IA, iaTexto, iaSubtitulo, ganchoShort, mensajeShort, serieShort, fondoShort, rotuloIAShort, estiloSubtitulosIA, divididaGraph, correlarEnvolventes, envolventeDeMuestras, envolventeDeArchivo, desfaseDeEnvolventes, sincronizarPorSonido, loadGuion, buildShort, famPeso, anchoPieza }); // Fase H, conector 3.19.0 (tests)
