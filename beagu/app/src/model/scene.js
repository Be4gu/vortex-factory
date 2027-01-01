import { normTrans } from './transitions.js';
import { H, W, MAX_DUR, clamp, clone, uid } from '../core/base.js';
import { EASES, IDLE_ANIMS, IN_ANIMS, OUT_ANIMS, fmtClock, parseClock } from '../engine/anim.js';
import { KEY_COLORS, KEY_EASES, KEY_NAMES, isColorKey, keyRange } from '../engine/keys.js';
import { mapElementLayer, saneaExtras } from './extras.js';
import { BG } from '../engine/backgrounds.js';
import { FONT_W } from '../engine/fonts.js';
import { CUSTOM_ICONS, ICONS } from '../engine/icons.js';
import { BLENDS, SHAPE_LIST, isStroked, layerLabel, scaleLayer } from '../engine/layers.js';
import { NODE_SHAPES, phaseTiming, tableTiming } from '../engine/templates.js';
import { CUSTOM_SHAPES } from '../engine/vector.js';
import { MOTIVO_LIST } from '../engine/motivos.js';
import { LAYER_STYLE, SCENE_DEFAULTS as D, TH, TW } from './defaults.js';
import { normalizeCues } from './subtitles.js';
import { KIT_DEFECTO, idValido } from './marca.js';
import { ASPECTS, docSize } from './formats.js';
import { cleanLinks } from './links.js';
import { assignPistas, ensureTracks, separateOverlaps } from './tracks.js';
import { LIBRARY, camposOverrides, libId } from './library.js';
import { TPL_DEFAULTS } from './tpl-defaults.js';

/* ============================================================
   ESCENAS CREADAS DESDE FUERA (conector de Claude)
   normalizar · macros · bandeja de entrada
   ============================================================ */
const HEX = /^#[0-9a-f]{6}$/i;
const col = (v, d) => (typeof v === 'string' && HEX.test(v) ? v : d);
const num = (v, d, lo = -1e6, hi = 1e6) => (Number.isFinite(+v) && v !== '' && v !== null ? clamp(+v, lo, hi) : d);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const str = (v, d = '') => (typeof v === 'string' ? v.slice(0, 400) : v == null ? d : String(v).slice(0, 400));
const clockOrNum = v => (typeof v === 'string' && /:/.test(v) ? parseClock(v) : num(v, NaN));

/* fotogramas clave de una escena de Claude: { x: [{ t, v, ease?, bz? }] } o, más corto, { x: [[t, v, ease?]] }.
   Se descartan los que no valen; t dentro de la animación; dos claves en el mismo instante: vale la última */
function normalizeKeys(raw, dur, DW, DH) {
  if (!raw || typeof raw !== 'object') return undefined;
  const RANGE = keyRange(DW, DH), out = {};
  for (const p of KEY_NAMES) {
    if (!Array.isArray(raw[p])) continue;
    const list = [], isCol = KEY_COLORS.includes(p);
    for (const k0 of raw[p].slice(0, 200)) {
      const k = Array.isArray(k0) ? { t: k0[0], v: k0[1], ease: k0[2] } : k0;
      if (!k || typeof k !== 'object') continue;
      const t = num(k.t, NaN, 0, dur), v = isCol ? (isColorKey(k.v) ? String(k.v).toLowerCase() : NaN) : num(k.v, NaN, ...RANGE[p]); if (!Number.isFinite(t) || (!isCol && !Number.isFinite(v)) || (isCol && typeof v !== 'string')) continue;
      const o = { t, v };
      if (KEY_EASES.some(e => e[0] === k.ease) && k.ease !== 'suave') o.ease = k.ease;
      if (o.ease === 'bezier') o.bz = Array.isArray(k.bz) && k.bz.length === 4 && k.bz.every(Number.isFinite) ? [clamp(k.bz[0]), clamp(k.bz[1], -2, 3), clamp(k.bz[2]), clamp(k.bz[3], -2, 3)] : [.33, 0, .2, 1];
      const same = list.findIndex(o2 => Math.abs(o2.t - t) < 1e-6); if (same >= 0) list.splice(same, 1);
      list.push(o);
    }
    if (list.length) out[p] = list.sort((a, b) => a.t - b.t);
  }
  return Object.keys(out).length ? out : undefined;
}
/* ---------- medios desde fuera (conector): vídeos y audios guardados en app/medios/ ----------
   escena.media = [{ id, kind: 'video' | 'audio', name, w?, h?, dur?, file: 'medios/….mp4' }]: la app los carga desde esa dirección (sin IndexedDB).
   Las capas `video` y `audio` apuntan a uno por su id (src). Lo que no tiene archivo en medios/ no vale: se descarta. */
const MEDIA_FILE = /^medios\/[\w][\w.\- ()]{0,120}$/;
function sanitizeMedia(raw) {
  const seen = new Set(), out = [];
  for (const m of Array.isArray(raw) ? raw.slice(0, 200) : []) {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !/^[\w-]{1,64}$/.test(m.id) || seen.has(m.id) || !['video', 'audio'].includes(m.kind)) continue;
    if (typeof m.file !== 'string' || !MEDIA_FILE.test(m.file) || m.file.includes('..')) continue;
    seen.add(m.id);
    const w = num(m.w, 0, 0, 20000), h = num(m.h, 0, 0, 20000), dur = num(m.dur, 0, 0, 86400);
    out.push({ id: m.id, kind: m.kind, name: str(m.name, m.file.slice(7)).slice(0, 120), ...(m.kind === 'video' && w > 0 && h > 0 ? { w, h } : {}), ...(dur > 0 ? { dur } : {}), file: m.file, ...(m.kind === 'audio' && (m.canal === 'L' || m.canal === 'R') && typeof m.par === 'string' && /^[\w-]{1,64}$/.test(m.par) ? { canal: m.canal, par: m.par } : {}) });
  }
  return out;
}
/* transcripciones guardadas (Fase I.1): doc.transcripciones = [{ id: clave, medio, archivo: 'medios/transcripciones/….json', desde, dur, palabras, frases, idioma? }] cuelgan de un medio del proyecto */
const TRANS_FILE = /^medios\/transcripciones\/[\w][\w.\- ()]{0,120}\.json$/;
function sanitizeTranscripciones(raw, media) {
  const seen = new Set(), out = [];
  for (const t of Array.isArray(raw) ? raw.slice(0, 500) : []) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !/^[0-9a-f]{10}$/.test(t.id) || seen.has(t.id) || !media.some(m => m.id === t.medio)) continue;
    if (typeof t.archivo !== 'string' || !TRANS_FILE.test(t.archivo) || t.archivo.includes('..')) continue;
    seen.add(t.id);
    out.push({ id: t.id, medio: t.medio, archivo: t.archivo, desde: num(t.desde, 0, 0, 86400), dur: num(t.dur, 0, 0, 86400), palabras: Math.round(num(t.palabras, 0, 0, 1e6)), frases: Math.round(num(t.frases, 0, 0, 1e5)), ...(typeof t.idioma === 'string' && /^[a-z]{2,3}$/.test(t.idioma) ? { idioma: t.idioma } : {}) });
  }
  return out;
}
/* medio al que apunta una capa video/audio (un audio puede ser el sonido de un medio de vídeo); null si no hay */
const mediaOf = (L, media) => { const m = L && typeof L.src === 'string' ? media.find(x => x.id === L.src) : null; return m && (L.type === 'audio' || m.kind === 'video') ? m : null; };
/* tramo de la capa en la animación: start, y end (o start + dur; si no, lo que queda del medio desde from, o 5 s) */
function mediaSpan(L, item, maxEnd = Infinity) {
  const start = num(L.start, 0, 0, MAX_DUR), from = num(L.from, 0, 0, 86400);
  const len = L.end != null && L.end !== '' && Number.isFinite(+L.end) ? +L.end - start : L.dur != null && L.dur !== '' && Number.isFinite(+L.dur) ? +L.dur : item && item.dur ? item.dur - from : 5;
  return { start, end: clamp(start + Math.max(.1, len), start + .1, Math.max(start + .1, maxEnd)) };
}
const isMediaType = t => t === 'video' || t === 'audio';

/* shorts S3: saneado de `fondoBorroso` (booleano) y `tapar` (lista de [x, y, w, h] recortados a 0–1; los inválidos se descartan) de una capa de vídeo */
function saneaShortVideo(L) {
  const out = {};
  if (L.fondoBorroso === true) out.fondoBorroso = true;
  const zonas = (Array.isArray(L.tapar) ? L.tapar : []).slice(0, 8).map(z => (Array.isArray(z) && z.length === 4 && z.every(v => Number.isFinite(+v) && v !== '' && v !== null) ? z.map(v => clamp(+v, 0, 1)) : null)).filter(z => z && z[2] > 0 && z[3] > 0);
  if (zonas.length) out.tapar = zonas;
  return out;
}
/* /shorts S3 */
function normalizeLayer(L, motion, DW, DH, dur, media = [], kitId = undefined) {
  if (!L || typeof L !== 'object') return null;
  const type = oneOf(L.type, ['text', 'shape', 'sticker', 'image', 'fases', 'tabla', 'subtitulos', 'video', 'audio'], null); if (!type) return null;
  if ((type === 'subtitulos' || isMediaType(type)) && !motion) return null; // los subtítulos, los vídeos y los audios solo existen en animaciones
  const item = isMediaType(type) ? mediaOf(L, media) : null;
  if (isMediaType(type)) { if (!item) return null; L = { ...L, ...mediaSpan(L, item, dur) }; }
  const SUB = type === 'subtitulos' ? LAYER_STYLE.subtitulos(DW, DH, kitId) : null;
  const o = { id: uid(), type, x: num(L.x, SUB ? SUB.x : DW / 2, -DW, DW * 2), y: num(L.y, SUB ? SUB.y : DH / 2, -DH, DH * 2), rot: num(L.rot, 0, -360, 360), opacity: num(L.opacity, 1, 0, 1), name: L.name ? str(L.name).slice(0, 40) : undefined };
  // aspecto por defecto: el mismo estilo que usa el editor para ese tipo de capa (k = ancho del lienzo / 1280)
  const k = DW / 1280, shapeName = type === 'shape' ? (CUSTOM_SHAPES.has(L.shape) || MOTIVO_LIST.includes(L.shape) || (L.shape === 'ruta' && Array.isArray(L.pts) && L.pts.length > 1) ? L.shape : oneOf(L.shape, SHAPE_LIST.map(s => s[0]), D.shape.shape)) : null;
  const S = SUB || (type === 'text' ? LAYER_STYLE.text(k) : type === 'shape' ? LAYER_STYLE.shape(shapeName, k) : type === 'sticker' ? LAYER_STYLE.sticker(k) : LAYER_STYLE.image());
  const shadow = { shadow: L.shadow == null ? S.shadow : !!L.shadow, shadowColor: col(L.shadowColor, S.shadowColor), shadowA: num(L.shadowA, S.shadowA, 0, 1), shadowBlur: num(L.shadowBlur, S.shadowBlur, 0, 200), shadowX: num(L.shadowX, S.shadowX, -200, 200), shadowY: num(L.shadowY, S.shadowY, -200, 200) };
  if (type === 'text') {
    const T = D.text;
    Object.assign(o, shadow, {
      text: str(L.text, T.text), font: FONT_W[L.font] ? L.font : S.font, size: num(L.size, S.size, 6, 800), fill: col(L.fill, T.fill), fill2: col(L.fill2, T.fill2), grad: !!L.grad,
      stroke: col(L.stroke, S.stroke), strokeW: num(L.strokeW, S.strokeW, 0, 60), upper: !!L.upper, italic: !!L.italic, lh: num(L.lh, S.lh, .6, 2), align: oneOf(L.align, ['center', 'left', 'right'], S.align), spacing: num(L.spacing, S.spacing, -20, 60),
      box: !!L.box, boxColor: col(L.boxColor, T.boxColor), boxPad: num(L.boxPad, T.boxPad, 0, 120), boxRadius: num(L.boxRadius, T.boxRadius, 0, 200),
      counter: !!L.counter, cfmt: oneOf(L.cfmt, ['num', 'time'], T.cfmt), cease: oneOf(L.cease, ['out', 'inout', 'linear'], T.cease), cdur: num(L.cdur, T.cdur, .1, 60), cdelay: num(L.cdelay, T.cdelay, 0, 60), cdec: num(L.cdec, T.cdec, 0, 2),
    });
    if (o.counter) { const f = clockOrNum(L.cfrom), t = clockOrNum(L.cto); o.cfrom = Number.isFinite(f) ? f : T.cfrom; o.cto = Number.isFinite(t) ? t : T.cto; }
  }
  if (type === 'subtitulos') {
    const T = D.text;
    Object.assign(o, shadow, {
      font: FONT_W[L.font] ? L.font : S.font, size: num(L.size, S.size, 6, 800), fill: col(L.fill, S.fill), fill2: col(L.fill2, T.fill2), grad: !!L.grad,
      stroke: col(L.stroke, S.stroke), strokeW: num(L.strokeW, S.strokeW, 0, 60), upper: L.upper == null ? S.upper : !!L.upper, italic: !!L.italic, lh: num(L.lh, S.lh, .6, 2), align: oneOf(L.align, ['center', 'left', 'right'], S.align), spacing: num(L.spacing, S.spacing, -20, 60),
      box: !!L.box, boxColor: col(L.boxColor, T.boxColor), boxPad: num(L.boxPad, T.boxPad, 0, 120), boxRadius: num(L.boxRadius, T.boxRadius, 0, 200),
      wrapW: num(L.wrapW, S.wrapW, 0, DW * 3), hlStyle: oneOf(L.hlStyle, ['color', 'box', 'none'], S.hlStyle), hlColor: col(L.hlColor, L.hlStyle === 'box' ? '#E62117' : S.hlColor),
    });
    if (L.font == null) { if (S.weight && L.weight == null) o.weight = S.weight; if (S.shadows && L.shadows == null) o.shadows = S.shadows; } // un subtítulo nuevo sin estilo propio sale con el de la marca; los ya guardados llevan el suyo
    const nc = normalizeCues(L.cues ?? L.frases, motion ? dur : 600, L.voz); o.cues = nc.cues; if (nc.voz.length) o.voz = nc.voz;
    if (motion && L.fuente && typeof L.fuente === 'object' && typeof L.fuente.pista === 'string' && L.fuente.pista) o.fuente = { pista: L.fuente.pista.slice(0, 40), ...(typeof L.fuente.nombre === 'string' ? { nombre: L.fuente.nombre.slice(0, 30) } : {}) }; // «Subtitular pista»: de qué pista salen las frases (Fase I.2)
  }
  if (type === 'shape') {
    Object.assign(o, shadow, { shape: shapeName, w: num(L.w, S.w, 2, DW * 3), h: num(L.h, S.h, 2, DH * 3), fill: col(L.fill, D.shape.fill), fill2: col(L.fill2, S.fill2), grad: !!L.grad, fade: !!L.fade, stroke: col(L.stroke, S.stroke), strokeW: num(L.strokeW, S.strokeW, 0, 80), radius: num(L.radius, S.radius, 0, 1000) });
    if (shapeName === 'ruta') { o.pts = L.pts.slice(0, 800).map(p => [num(p[0], 0, 0, 1), num(p[1], 0, 0, 1)]); if (L.area) o.area = true; }
  }
  if (type === 'sticker') Object.assign(o, shadow, { size: num(L.size, S.size, 10, 1200), fill: col(L.fill, D.sticker.fill), icon: L.icon && (ICONS[L.icon] || CUSTOM_ICONS.has(L.icon)) ? L.icon : D.sticker.icon });
  if (type === 'video') {
    Object.assign(o, shadow, {
      src: item.id, file: str(L.file, item.name).slice(0, 120), w: num(L.w, DW, 20, DW * 3), ph: num(L.ph, item.w && item.h ? item.h / item.w : .5625, .05, 20), from: num(L.from, 0, 0, 86400), vol: num(L.vol, 1, 0, 3),
      frame: L.frame == null ? true : !!L.frame, fh: num(L.fh ?? L.h, DH, 20, DH * 3), zoom: num(L.zoom, 1, 1, 20), ox: num(L.ox, 0, -1, 1), oy: num(L.oy, 0, -1, 1), bright: 100, contrast: 100, sat: 100,
    });
    if (L.muted === true) o.muted = true;
    if (L.silent === true) o.silent = true;
    if (typeof L.link === 'string' && L.link) o.link = L.link.slice(0, 40);
    Object.assign(o, saneaShortVideo(L)); // fondoBorroso y tapar (los dibuja el render del vídeo)
  }
  if (motion && (type === 'video' || type === 'image')) { const tr = normTrans(L.trans); if (tr) o.trans = tr; } // transición con el clip anterior de su pista
  if (type === 'audio') {
    Object.assign(o, { src: item.id, file: str(L.file, item.name).slice(0, 120), from: num(L.from, 0, 0, 86400), vol: num(L.vol, 1, 0, 3) });
    if (L.muted === true) o.muted = true;
    if (typeof L.link === 'string' && L.link) o.link = L.link.slice(0, 40);
  }
  if (type === 'image') Object.assign(o, shadow, { src: null, frame: true, w: num(L.w, D.image.w, 20, DW * 2), fh: num(L.h ?? L.fh, D.image.fh, 20, DH * 2), hint: str(L.hint, D.image.hint), zoom: 1, ox: 0, oy: 0, bright: 100, contrast: 100, sat: 100 });
  // foto de app/medios/fotogramas/ (sacar_fotogramas del conector): la bandeja de entrada la carga al guardar la miniatura y, con quitarFondo, recorta a la persona
  if (type === 'image' && typeof L.foto === 'string' && /^medios\/fotogramas\/[\w.\- ()]{1,120}\.(png|jpe?g)$/i.test(L.foto)) { o.foto = L.foto; if (L.quitarFondo === true) o.quitarFondo = true; }
  if (type === 'fases') {
    const TF = TPL_DEFAULTS.fases, palette = ['#22D3C5', '#FFB020', '#FF4D6D', '#7C8CFF', '#8BE36B'];
    const rawP = Array.isArray(L.phases) && L.phases.length ? L.phases.slice(0, 12) : TF.phases;
    const phases = rawP.map((p, i) => {
      const dp = /** @type {any} */ (TF.phases[i] || {}), q = p && typeof p === 'object' ? p : {};
      return {
        label: str(q.label, dp.label || 'FASE ' + String(i + 1).padStart(2, '0')),
        name: str(q.name, dp.name || 'FASE'),
        detail: str(q.detail, dp.detail ?? ''),
        color: col(q.color, dp.color || palette[i % palette.length]),
        shape: oneOf(q.shape, NODE_SHAPES.map(s => s[0]), dp.shape || 'esfera'),
        icon: q.icon && (ICONS[q.icon] || CUSTOM_ICONS.has(q.icon)) ? q.icon : (dp.icon || 'montana'),
        start: q.start === Infinity ? Infinity : num(q.start, dp.start ?? Math.round((1 + i * .75) * 100) / 100, 0, 120),
      };
    });
    Object.assign(o, shadow, {
      font: FONT_W[L.font] ? L.font : TF.font,
      title: str(L.title, TF.title),
      subtitle: str(L.subtitle, TF.subtitle),
      showTitle: L.showTitle == null ? TF.showTitle : !!L.showTitle,
      highlightLast: L.highlightLast == null ? TF.highlightLast : !!L.highlightLast,
      orbit: L.orbit == null ? TF.orbit : !!L.orbit,
      speed: num(L.speed, TF.speed, .2, 5),
      hold: num(L.hold, TF.hold, .5, 60),
      outro: L.outro == null ? TF.outro : !!L.outro,
      phases,
    });
  }
  if (type === 'tabla') {
    const TT = TPL_DEFAULTS.tabla;
    const rawR = Array.isArray(L.rows) && L.rows.length ? L.rows.slice(0, 16) : TT.rows;
    const rows = rawR.map((r, i) => {
      const dr = /** @type {any} */ (TT.rows[i] || {}), q = r && typeof r === 'object' ? r : {};
      const a = num(q.a, dr.a ?? 100, 0, 1e6), b = num(q.b, dr.b ?? 90, 0, 1e6);
      const autoPct = a > 0 ? Math.round(b / a * 100) : 0;
      const pct = q.pct != null && q.pct !== '' && Number.isFinite(+q.pct) ? clamp(+q.pct, 0, 1000) : autoPct;
      return {
        name: str(q.name, dr.name || 'Ejercicio ' + (i + 1)),
        a, b, pct,
        start: q.start === Infinity ? Infinity : num(q.start, dr.start ?? Math.round((1.2 + i * 3) * 100) / 100, 0, 120),
      };
    });
    Object.assign(o, shadow, {
      font: FONT_W[L.font] ? L.font : TT.font,
      title: str(L.title, TT.title),
      subtitle: str(L.subtitle, TT.subtitle),
      colA: str(L.colA, TT.colA),
      colB: str(L.colB, TT.colB),
      colorA: col(L.colorA, TT.colorA),
      colorB: col(L.colorB, TT.colorB),
      colorOk: col(L.colorOk, TT.colorOk),
      colorBad: col(L.colorBad, TT.colorBad),
      unit: str(L.unit, TT.unit),
      threshold: num(L.threshold, TT.threshold, 0, 200),
      focus: L.focus == null ? TT.focus : !!L.focus,
      summary: L.summary == null ? TT.summary : !!L.summary,
      hold: num(L.hold, TT.hold, .5, 60),
      outro: L.outro == null ? TT.outro : !!L.outro,
      rows,
    });
  }
  if (motion) {
    const M = D.motion, start = num(L.start, 0, 0, dur - .1), isTpl = type === 'fases' || type === 'tabla' || isMediaType(type), quiet = isTpl || type === 'subtitulos';
    Object.assign(o, { start, end: clamp(num(L.end, dur, 0, dur), start + .1, dur), inAnim: isTpl ? 'none' : oneOf(L.inAnim, IN_ANIMS.map(a => a[0]), quiet ? 'none' : M.inAnim), inDur: num(L.inDur, M.inDur, .05, 20), outAnim: isTpl ? 'none' : oneOf(L.outAnim, OUT_ANIMS.map(a => a[0]), quiet ? 'none' : M.outAnim), outDur: num(L.outDur, M.outDur, .05, 10), idle: oneOf(L.idle, IDLE_ANIMS.map(a => a[0]), M.idle) });
    // curva e intensidad: solo si vienen (sin ellas, cada animación usa la suya, como siempre)
    if (EASES[L.inEase]) o.inEase = L.inEase;
    if (EASES[L.outEase]) o.outEase = L.outEase;
    if (L.inAmt != null) o.inAmt = num(L.inAmt, 1, 0, 4);
    if (L.outAmt != null) o.outAmt = num(L.outAmt, 1, 0, 4);
    // fotogramas clave, escala y desenfoque de movimiento: solo si vienen
    const keys = normalizeKeys(L.keys, dur, DW, DH); if (keys) o.keys = keys;
    if (L.scale != null) o.scale = num(L.scale, 1, 0, 20);
    if (L.mblur) o.mblur = true;
    // texto por trozos y palabra resaltada
    if (type === 'text') {
      if (['letter', 'word', 'line'].includes(L.split)) { o.split = L.split; if (L.splitDelay != null) o.splitDelay = num(L.splitDelay, .1, 0, 2); }
      if (typeof L.hlWord === 'string' && L.hlWord.trim()) Object.assign(o, { hlWord: str(L.hlWord).slice(0, 40), hlStyle: oneOf(L.hlStyle, ['color', 'box'], 'color'), hlColor: col(L.hlColor, L.hlStyle === 'box' ? '#E62117' : '#FFD400'), hlAt: num(L.hlAt, o.start + 1, 0, dur) });
    }
  }
  saneaExtras(L, o, type, motion, DW, DH); // peso, pivote, sombra con expansión, grupos compuestos, curva propia y efectos puntuales (extras.js)
  if (['alpha', 'inverse'].includes(L.matte)) o.matte = L.matte;
  if (BLENDS.includes(L.blend) && L.blend !== 'normal') o.blend = L.blend;
  if (o.name === undefined) delete o.name;
  if (motion && typeof L.track === 'string' && L.track) o.track = L.track.slice(0, 40); // pista del clip (doc.tracks)
  if (motion && L.pista !== undefined && L.pista !== null && L.pista !== '') o.pista = str(L.pista).slice(0, 20); // «V2», «A1»: el que construye la escena la convierte en `track` (assignPistas)
  return o;
}

/* ---------- macro: línea de tiempo con horas ---------- */
/** capas de la línea de tiempo; `lastArrival` es el segundo en que llega al último punto
 * @returns {any[] & { lastArrival?: number }} */
function timelineLayers(m, dur) {
  const pts = (Array.isArray(m.points) ? m.points : []).map(p => ({ min: clockOrNum(p.time ?? p.hora), label: str(p.label ?? p.texto ?? '') })).filter(p => Number.isFinite(p.min)).slice(0, 8);
  if (pts.length < 2) return [];
  for (let i = 1; i < pts.length; i++) if (pts[i].min <= pts[i - 1].min) pts[i].min += 1440; // pasa de medianoche
  const x0 = num(m.x0, 220), x1 = num(m.x1, 1700), y = num(m.y, 640), start = num(m.start, .8, 0, 60);
  const colors = (Array.isArray(m.colors) ? m.colors : []).map(c => col(c, null)).filter(Boolean);
  const palette = colors.length ? colors : ['#22D3C5', '#FFB020', '#FF4D6D', '#7C8CFF', '#3DDC84'];
  const total = pts[pts.length - 1].min - pts[0].min, anim = num(m.duration ?? m.animDur, Math.min(9, 1.6 * (pts.length - 1) + 1), .5, 60);
  const X = mn => x0 + (mn - pts[0].min) / total * (x1 - x0);
  const segs = []; let t = start + .5;
  for (let i = 0; i < pts.length - 1; i++) { const d = Math.max(.7, anim * (pts[i + 1].min - pts[i].min) / total); segs.push({ a: pts[i], b: pts[i + 1], t0: t, d, color: palette[i % palette.length] }); t += d + .35; }
  /** @type {any[] & { lastArrival?: number }} */
  const L = [];
  const base = { end: dur, outAnim: 'fade', outDur: .5 };
  // la macro es un diseño propio: fija lo que antes salía de los valores por defecto de las escenas, para que no cambie de aspecto
  const shadowOff = { shadow: false, shadowColor: '#000000', shadowA: .5, shadowBlur: 20, shadowX: 0, shadowY: 6 };
  const KT = { ...shadowOff, strokeW: 0, lh: 1.05 }, KS = { ...shadowOff, strokeW: 0, fill2: '#000000', radius: 0 };
  if (m.title) L.push(Object.assign({}, KT, { type: 'text', text: str(m.title), x: (x0 + x1) / 2, y: y - 400, font: 'Anton', size: 92, upper: true, shadow: true, shadowA: .5, shadowBlur: 24, start, inAnim: 'up' }, base));
  L.push(Object.assign({}, KS, { type: 'shape', shape: 'rect', x: (x0 + x1) / 2, y, w: x1 - x0, h: 16, radius: 8, fill: '#FFFFFF', opacity: .16, start, inAnim: 'wipe', inDur: .6 }, base));
  segs.forEach((s, i) => {
    const xa = X(s.a.min), xb = X(s.b.min);
    L.push(Object.assign({}, KS, { type: 'shape', shape: 'rect', name: `Barra ${fmtClock(s.a.min)}–${fmtClock(s.b.min)}`, x: (xa + xb) / 2, y, w: Math.max(4, xb - xa), h: 16, radius: 8, fill: s.color, start: s.t0, inAnim: 'wipe', inDur: s.d }, base));
  });
  if (m.clock !== false) segs.forEach((s, i) => {
    const last = i === segs.length - 1;
    L.push(Object.assign({}, KT, { type: 'text', name: `Reloj ${i + 1}`, text: '#', counter: true, cfmt: 'time', cfrom: s.a.min, cto: s.b.min, cdur: s.d, cease: 'inout', x: (x0 + x1) / 2, y: y - (m.title ? 215 : 230), font: 'Anton', size: 150, fill: '#FFFFFF', shadow: true, shadowA: .5, shadowBlur: 30,
      start: i === 0 ? start : s.t0, inAnim: i === 0 ? 'pop' : 'none', end: last ? dur : segs[i + 1].t0, outAnim: last ? 'fade' : 'none', outDur: .5 }));
  });
  pts.forEach((p, j) => {
    const x = X(p.min), tArr = j === 0 ? start + .2 : segs[j - 1].t0 + segs[j - 1].d, c = j === 0 ? segs[0].color : segs[j - 1].color, up = j % 2 === 0;
    L.push(Object.assign({}, KS, { type: 'shape', shape: 'circle', name: `Punto ${fmtClock(p.min)}`, x, y, w: 40, h: 40, fill: c, stroke: '#FFFFFF', strokeW: 6, shadow: true, shadowColor: c, shadowA: .9, shadowBlur: 24, start: tArr, inAnim: 'pop', inDur: .5 }, base));
    L.push(Object.assign({}, KT, { type: 'text', text: fmtClock(p.min), x, y: y + (up ? -62 : 70), font: 'Anton', size: 52, fill: '#FFFFFF', start: tArr + .08, inAnim: up ? 'up' : 'down', inDur: .45 }, base));
    if (p.label) L.push(Object.assign({}, KT, { type: 'text', text: p.label, x, y: y + (up ? 72 : -60), font: 'Archivo Black', size: 30, fill: c, upper: true, spacing: 2, start: tArr + .18, inAnim: up ? 'down' : 'up', inDur: .45 }, base));
  });
  L.lastArrival = segs.length ? segs[segs.length - 1].t0 + segs[segs.length - 1].d : start;
  return L;
}
/* ---------- macro: ruta GPS ----------
   {"type":"ruta","gpx":"…"}: el conector lee el .gpx/.tcx (servidor/gpx.cjs) y deja en la capa los puntos simplificados (`puntos`
   [[lat, lon, alt, km]]), el perfil (`alt`, `sub`: 200 muestras de altitud y desnivel acumulado) y `datos` (km, desnivelPos, altMax…).
   Aquí se proyecta y se encaja en el rectángulo (x, y = centro; w, h) y sale: el trazado que se dibuja, el punto que lo recorre (claves),
   el perfil que se rellena y los contadores de km y de desnivel, todo al mismo ritmo (el «draw» y el «wipe» usan la curva eIO). */
const eIOc = x => (x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
function rutaLayers(m, dur) {
  const P = (Array.isArray(m.puntos) ? m.puntos : []).filter(p => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1])).slice(0, 800);
  if (P.length < 2) return [];
  const dat = m.datos && typeof m.datos === 'object' ? m.datos : {};
  const start = num(m.start, .6, 0, 60), D = num(m.duration ?? m.animDur, 8, 1, 90);
  const bx = num(m.x, 640, -4000, 4000), by = num(m.y, 560, -4000, 4000), bw = num(m.w, 1080, 40, 4000), bh = num(m.h, 880, 40, 4000);
  const color = col(m.color, '#22D3C5'), accent = col(m.colorPunto ?? m.accent, '#FFB020');
  // proyección plana (x con el coseno de la latitud) y encaje conservando proporciones
  const lat0 = P.reduce((a, p) => a + +p[0], 0) / P.length, kx = Math.cos(lat0 * Math.PI / 180);
  const xy = P.map(p => [+p[1] * kx, -+p[0]]);
  const x0 = Math.min(...xy.map(p => p[0])), x1 = Math.max(...xy.map(p => p[0])), y0 = Math.min(...xy.map(p => p[1])), y1 = Math.max(...xy.map(p => p[1]));
  const sc = Math.min(bw / Math.max(x1 - x0, 1e-9), bh / Math.max(y1 - y0, 1e-9)), pw = Math.max(2, (x1 - x0) * sc), ph = Math.max(2, (y1 - y0) * sc);
  const px = xy.map(p => [bx - pw / 2 + (p[0] - x0) * sc, by - ph / 2 + (p[1] - y0) * sc]);
  const r4 = v => Math.round(v * 1e4) / 1e4;
  const cum = [0]; for (let i = 1; i < px.length; i++) cum.push(cum[i - 1] + Math.hypot(px[i][0] - px[i - 1][0], px[i][1] - px[i - 1][1]));
  const total = cum[cum.length - 1] || 1;
  const at = f => { // punto del trazado a la fracción f de su longitud
    const s = f * total; let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const sp = cum[i] - cum[i - 1], u = sp > 0 ? Math.min(1, Math.max(0, (s - cum[i - 1]) / sp)) : 0;
    return [px[i - 1][0] + (px[i][0] - px[i - 1][0]) * u, px[i - 1][1] + (px[i][1] - px[i - 1][1]) * u];
  };
  /** @type {any[] & { lastArrival?: number }} */
  const L = [], base = { end: dur, outAnim: 'fade', outDur: .5 };
  const shadowOff = { shadow: false, shadowColor: '#000000', shadowA: .5, shadowBlur: 20, shadowX: 0, shadowY: 6 };
  const KT = { ...shadowOff, strokeW: 0, lh: 1.05 }, KS = { ...shadowOff, strokeW: 0, fill2: '#000000', radius: 0 };
  // el trazado
  L.push(Object.assign({}, KS, { type: 'shape', shape: 'ruta', name: 'Trazado', x: bx, y: by, w: pw, h: ph, pts: px.map(p => [r4((p[0] - (bx - pw / 2)) / pw), r4((p[1] - (by - ph / 2)) / ph)]), fill: color, strokeW: 12, shadow: true, shadowColor: color, shadowA: .6, shadowBlur: 22, start, inAnim: 'draw', inDur: D }, base));
  // salida, llegada y el punto que avanza (claves de x e y con la misma curva que el trazado)
  const a0 = px[0], a1 = px[px.length - 1];
  L.push(Object.assign({}, KS, { type: 'shape', shape: 'circle', name: 'Salida', x: a0[0], y: a0[1], w: 30, h: 30, fill: '#3DDC84', stroke: '#FFFFFF', strokeW: 5, start, inAnim: 'pop', inDur: .4 }, base));
  L.push(Object.assign({}, KS, { type: 'shape', shape: 'circle', name: 'Llegada', x: a1[0], y: a1[1], w: 30, h: 30, fill: '#E62117', stroke: '#FFFFFF', strokeW: 5, start: start + D, inAnim: 'pop', inDur: .4 }, base));
  const N = 90, kxk = [], kyk = [];
  for (let i = 0; i <= N; i++) { const tf = i / N, p = at(eIOc(tf)), t = Math.min(119, start + tf * D); kxk.push({ t, v: Math.round(p[0] * 10) / 10, ease: 'linear' }); kyk.push({ t, v: Math.round(p[1] * 10) / 10, ease: 'linear' }); }
  L.push(Object.assign({}, KS, { type: 'shape', shape: 'circle', name: 'Punto', x: a0[0], y: a0[1], w: 38, h: 38, fill: accent, stroke: '#FFFFFF', strokeW: 6, shadow: true, shadowColor: accent, shadowA: .9, shadowBlur: 26, start, inAnim: 'pop', inDur: .4, keys: { x: kxk, y: kyk } }, base));
  // panel de la derecha: título, contadores y perfil
  const cx = 1500, tit = m.title ? str(m.title) : '';
  if (tit) L.push(Object.assign({}, KT, { type: 'text', name: 'Título', text: tit, x: cx, y: 95, font: 'Anton', size: 74, upper: true, fill: '#FFFFFF', shadow: true, shadowA: .5, shadowBlur: 24, start, inAnim: 'up' }, base));
  const km = Number.isFinite(+dat.km) ? +dat.km : (+P[P.length - 1][3] || 0), pos = Number.isFinite(+dat.desnivelPos) ? +dat.desnivelPos : null;
  if (m.contadores !== false) {
    const big = { font: 'Anton', size: 150, fill: '#FFFFFF', shadow: true, shadowA: .5, shadowBlur: 30 };
    L.push(Object.assign({}, KT, { type: 'text', name: 'Etiqueta km', text: 'DISTANCIA', x: cx, y: 200, font: 'Archivo Black', size: 30, fill: color, upper: true, spacing: 4, start, inAnim: 'fade' }, base));
    L.push(Object.assign({}, KT, big, { type: 'text', name: 'Contador km', text: '# km', counter: true, cfmt: 'num', cdec: 2, cfrom: 0, cto: km, cdur: D, cease: 'inout', x: cx, y: 320, start, inAnim: 'none' }, base));
    if (pos != null) {
      L.push(Object.assign({}, KT, { type: 'text', name: 'Etiqueta desnivel', text: 'DESNIVEL +', x: cx, y: 450, font: 'Archivo Black', size: 30, fill: accent, upper: true, spacing: 4, start, inAnim: 'fade' }, base));
      // el desnivel no crece a ritmo constante ni al de la animación: se reparte en tramos de igual TIEMPO, cada uno con su contador lineal
      const sub = Array.isArray(m.sub) && m.sub.length > 1 ? m.sub.map(Number) : null, S = sub ? 20 : 1;
      const subAt = f => { if (!sub) return pos * f; const q = f * (sub.length - 1), i = Math.min(sub.length - 2, Math.floor(q)); return sub[i] + (sub[i + 1] - sub[i]) * (q - i); };
      for (let i = 0; i < S; i++) {
        const ta = start + i / S * D, tb = start + (i + 1) / S * D, fa = eIOc(i / S), fb = eIOc((i + 1) / S), last = i === S - 1;
        L.push(Object.assign({}, KT, big, { type: 'text', name: `Contador desnivel ${i + 1}`, text: '+# m', counter: true, cfmt: 'num', cdec: 0, cfrom: subAt(fa), cto: last ? pos : subAt(fb), cdur: Math.max(.1, tb - ta), cease: 'linear', x: cx, y: 565, fill: accent,
          start: i === 0 ? start : ta, inAnim: 'none', end: last ? dur : tb, outAnim: last ? 'fade' : 'none', outDur: .5 }));
      }
    }
  }
  const alt = Array.isArray(m.alt) && m.alt.length > 2 ? m.alt.map(Number) : null;
  if (alt && m.perfil !== false) {
    const pf = m.perfil && typeof m.perfil === 'object' ? m.perfil : {}, qx = num(pf.x, cx, -4000, 4000), qy = num(pf.y, 840, -4000, 4000), qw = num(pf.w, 700, 40, 4000), qh = num(pf.h, 260, 20, 4000);
    const lo = Math.min(...alt), hi = Math.max(...alt), rg = Math.max(1, hi - lo);
    L.push(Object.assign({}, KS, { type: 'shape', shape: 'ruta', name: 'Perfil de altitud', x: qx, y: qy, w: qw, h: qh, area: true, pts: alt.map((v, i) => [r4(i / (alt.length - 1)), r4(1 - .9 * (v - lo) / rg)]), fill: accent, strokeW: 6, start, inAnim: 'wipe', inDur: D }, base));
    L.push(Object.assign({}, KT, { type: 'text', name: 'Altitud máxima', text: `MÁX. ${Math.round(hi)} m`, x: qx, y: qy - qh / 2 - 34, font: 'Archivo Black', size: 28, fill: '#FFFFFF', upper: true, spacing: 2, start: start + D * .5, inAnim: 'fade' }, base));
  }
  L.lastArrival = start + D;
  return L;
}
const MACROS = { timeline: timelineLayers, ruta: rutaLayers };

/* ---------- elementos de la biblioteca (grupos de capas que ha creado Claude) ----------
   m = { nombre, x, y, start, escala }: sin x/y el grupo queda donde se diseñó (escalado al lienzo).
   Un grupo con g.lienzo ('9:16'…) se diseñó en ese lienzo (1080×1920): en un documento del mismo formato queda a su tamaño, en otro se ajusta (cabe entero).
   Devuelve capas sin normalizar del todo (como las macros): end > 100 significa «hasta el final». */
function elementLayers(m, DW, DH) {
  const g = LIBRARY.groups.get(libId(m.nombre ?? m.id));
  /** @type {any[] & { need?: number }} */
  const out = []; if (!g) return out;
  const [GW, GH] = g.lienzo ? docSize({ aspect: g.lienzo }) : [W, H];
  const k = (g.lienzo ? Math.min(DW / GW, DH / GH) : DW / W) * num(m.escala, 1, .1, 10), ax = num(m.x, g.ancla.x * DW / GW, -DW, DW * 2), ay = num(m.y, g.ancla.y * DH / GH, -DH, DH * 2), t0 = num(m.start, 0, 0, 119), tags = new Map();
  const cambios = camposOverrides(g, m.campos); // valores de los campos editables del grupo (J.4)
  for (const [i, L0] of g.capas.entries()) {
    const L = clone(L0); if (cambios.has(i)) Object.assign(L, cambios.get(i)); scaleLayer(L, k);
    L.x = ax + (L0.x - g.ancla.x) * k; L.y = ay + (L0.y - g.ancla.y) * k;
    L.start = t0 + L0.start; L.end = L0.end >= 119.9 ? 999 : t0 + L0.end;
    mapElementLayer(L, L0, { ancla: g.ancla, ax, ay, k, t0, tags }); // claves, grupos compuestos y sombras a la nueva posición, escala e instante
    out.push(L);
  }
  out.need = t0 + g.dur;
  return out;
}
/* un grupo de la biblioteca listo para añadir a un documento abierto (lo usa el menú del editor) */
function buildElement(g, { motion, DW, DH, dur, start = 0, campos = undefined }) {
  return elementLayers({ nombre: g.id, start, campos }, DW, DH).map(L => normalizeLayer(Object.assign(L, { end: L.end > 100 ? dur : Math.min(L.end, dur) }), motion, DW, DH, dur)).filter(Boolean);
}

/* ---------- editar un proyecto ya guardado (orden «editar» del conector) ---------- */
/** nombre con el que Claude se refiere a una capa: su nombre o, si no tiene, el que se ve en la lista de capas */
const layerRef = L => L.name || layerLabel(L);
/* capas a las que se refiere `ref`: un número es la posición (0 = la de más atrás); un texto, el nombre
   (si varias se llaman igual, todas; sin distinguir mayúsculas si no hay coincidencia exacta) */
function findLayers(layers, ref) {
  if (typeof ref === 'number' || /^\d+$/.test(String(ref))) { const L = layers[+ref]; return L ? [L] : []; }
  const s = String(ref ?? ''), exact = layers.filter(L => layerRef(L) === s);
  return exact.length ? exact : layers.filter(L => layerRef(L).toLowerCase() === s.toLowerCase());
}
const SCENE_KEYS = { motion: ['bg', 'dim', 'bgColor', 'dur', 'fps', 'file'], thumb: ['bgType', 'bg1', 'bg2', 'bgAngle', 'file'] };
/* orden = { escena?: { dur, bg… }, capas?: [{ capa, eliminar?, …cambios }], nuevas?: [capas] }.
   Solo cambia lo que se pide; los valores pasan por las mismas comprobaciones que una escena nueva.
   Devuelve { doc, avisos } (avisos = lo que no se ha podido aplicar) sin tocar `doc`. */
function applyEdits(doc, orden, kind) {
  const motion = kind === 'motion', [DW, DH] = motion ? docSize(doc) : [TW, TH], d = clone(doc), avisos = [];
  const o = orden && typeof orden === 'object' ? orden : {};
  if (motion) ensureTracks(d); // un proyecto de antes recibe sus pistas antes de nada, para que «V2» o «A1» se entiendan
  const touched = [];
  if (motion && Array.isArray(o.media)) { // medios nuevos (vídeos y audios de app/medios/) para las capas que se añaden o cambian
    const nuevos = sanitizeMedia(o.media); if (nuevos.length) d.media = [...(d.media || []).filter(m => !nuevos.some(n => n.id === m.id)), ...nuevos];
    if (nuevos.length < o.media.length) avisos.push('media: ' + (o.media.length - nuevos.length) + ' medios no valen (necesitan id, kind video/audio y file «medios/…»): se ignoran');
  }
  if (o.escena && typeof o.escena === 'object') {
    const keys = Object.keys(o.escena).filter(k => SCENE_KEYS[kind].includes(k));
    Object.keys(o.escena).filter(k => !keys.includes(k)).forEach(k => avisos.push(`escena: «${k}» no se puede cambiar`));
    const n = normalizeScene({ ...d, ...o.escena, layers: [] }, kind);
    for (const k of keys) d[k] = n[k];
    if (motion) d.layers.forEach(L => { L.end = Math.min(L.end, d.dur); L.start = Math.min(L.start, L.end - .1); });
  }
  for (const ch of Array.isArray(o.capas) ? o.capas : []) {
    if (!ch || typeof ch !== 'object') continue;
    const targets = findLayers(d.layers, ch.capa);
    if (!targets.length) { avisos.push(`no hay ninguna capa «${ch.capa}»`); continue; }
    if (ch.eliminar) { d.layers = d.layers.filter(L => !targets.includes(L)); continue; }
    const cambios = Object.fromEntries(Object.entries(ch).filter(([k]) => !['capa', 'eliminar', 'type', 'id'].includes(k)));
    for (const L of targets) {
      // en un vídeo o un audio, «dur» (duración del clip) vale en lugar de «end»; «end» y «start» no se pisan con el tramo que ya tenía
      const merged = { ...L, ...cambios }; if (isMediaType(L.type) && cambios.dur != null && cambios.end == null) delete merged.end;
      const n = normalizeLayer(merged, motion, DW, DH, motion ? d.dur : 120, d.media || []); if (!n) { if (isMediaType(L.type) && cambios.pista !== undefined) { L.pista = str(cambios.pista).slice(0, 20); touched.push(L); } if (isMediaType(L.type) && Object.keys(cambios).some(k => k !== 'pista')) avisos.push(`«${layerRef(L)}»: no se ha podido cambiar (¿el medio «${merged.src}» no está en el proyecto?)`); continue; }
      touched.push(L);
      for (const k of Object.keys(cambios)) {
        if (k === 'dur' && isMediaType(L.type)) { L.end = n.end; continue; }
        const key = L.type === 'image' && k === 'h' ? 'fh' : k;
        if (n[key] !== undefined) L[key] = n[key]; else if (!avisos.some(a => a.includes(`«${k}»`))) avisos.push(`«${k}» no existe en una capa ${L.type}: se ignora`);
      }
    }
  }
  cleanLinks(d.layers); // borrar un vídeo o un audio no deja un vínculo suelto en el otro
  for (const raw of Array.isArray(o.nuevas) ? o.nuevas.slice(0, 60) : []) {
    if (raw && (raw.type === 'elemento' || (raw.type === 'ruta' && motion))) { // un elemento de la biblioteca (con sus «campos») o una ruta GPS (con los puntos que metió el conector)
      const exp = raw.type === 'ruta' ? rutaLayers(raw, 120) : elementLayers(raw, DW, DH); if (!exp.length) avisos.push(raw.type === 'ruta' ? 'la ruta no trae puntos' : `el elemento «${raw.nombre}» no está en la biblioteca`);
      for (const L of exp) { const n = normalizeLayer(Object.assign({}, L, { end: L.end > 100 ? (motion ? d.dur : 120) : L.end }), motion, DW, DH, motion ? d.dur : 120); if (n) d.layers.push(n); }
      continue;
    }
    const n = normalizeLayer(raw, motion, DW, DH, motion ? d.dur : 120, d.media || []); if (n) d.layers.push(n); else avisos.push(raw && isMediaType(raw.type) ? `una capa ${raw.type} nueva no es válida (¿el medio «${raw.src}» no está en el proyecto?)` : 'una capa nueva no es válida'); }
  if (motion) { cleanLinks(d.layers); markSilent(d.layers); }
  if (motion) {
    touched.push(...d.layers.filter(L => L.pista !== undefined || !L.track));
    const moved = assignPistas(d, d.layers, avisos);
    ensureTracks(d); // las capas nuevas sin pista reciben la suya
    separateOverlaps(d, avisos, [...touched, ...moved]);
  }
  return { doc: d, avisos };
}

/* Miniaturas A/B/C desde el conector: la escena es la A y cada variante (hasta 2: B y C) son cambios sobre ella, con la forma de editar_animacion
   { escena?, capas?, nuevas? } (los campos sueltos de la escena, como bg1, también valen). Devuelve { doc, avisos } con doc.variants y doc.vi como los guarda
   ThumbEditor (la activa vive en el documento y su `data` es null; las demás guardan su documento entero). */
function withVariants(doc, variantes) {
  const list = (Array.isArray(variantes) ? variantes : []).filter(v => v && typeof v === 'object' && !Array.isArray(v)), avisos = [];
  if (list.length > 2) avisos.push('variantes: solo caben 3 miniaturas (A, B y C): se ignoran las demás');
  if (!list.length) return { doc, avisos };
  const base = clone(doc); delete base.variants; delete base.vi;
  const variants = [{ name: 'A', data: null }];
  list.slice(0, 2).forEach((v, i) => {
    const { escena, capas, nuevas, ...campos } = v, r = applyEdits(base, { escena: { ...campos, ...(escena && typeof escena === 'object' ? escena : {}) }, capas, nuevas }, 'thumb');
    avisos.push(...r.avisos.map(a => `variante ${'BC'[i]}: ${a}`));
    variants.push({ name: 'BC'[i], data: r.doc });
  });
  return { doc: { ...base, variants, vi: 0 }, avisos };
}

/* pistas de una escena de fuera: solo valen las que tienen id y tipo; las capas sin pista (o con una que no existe) reciben la suya en ensureTracks */
function sanitizeTracks(raw) {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set(), out = [];
  for (const t of raw.slice(0, 100)) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id || seen.has(t.id) || !['video', 'audio'].includes(t.kind)) continue;
    seen.add(t.id);
    out.push({ id: t.id.slice(0, 40), kind: t.kind, name: str(t.name, t.kind === 'video' ? 'V' : 'A').slice(0, 30), ...(t.hidden === true ? { hidden: true } : {}), ...(t.locked === true ? { locked: true } : {}), ...(t.muted === true ? { muted: true } : {}) });
  }
  return out;
}

/* un vídeo enlazado con un audio del mismo medio no suena por su cuenta (su sonido va en el audio): igual que al vincularlos en el editor */
function markSilent(layers) {
  for (const V of layers) if (V.type === 'video' && V.link && V.silent === undefined && layers.some(A => A.type === 'audio' && A.link === V.link && A.src === V.src)) V.silent = true;
}

function normalizeScene(escena, kind) {
  const e = escena && typeof escena === 'object' ? escena : {};
  const motion = kind === 'motion', [DW, DH] = motion ? docSize(e) : [TW, TH];
  const rawLayers = Array.isArray(e.layers) ? e.layers.slice(0, 200) : [];
  const media = motion ? sanitizeMedia(e.media) : [];
  // el kit de marca del proyecto (solo se guarda si no es el de siempre: sin campo = 'principal')
  const kitEscena = motion && idValido(e.kit) ? e.kit : undefined;
  // duración: la indicada o la que piden las capas y macros
  let dur = num(e.dur, NaN, 1, MAX_DUR);
  const pre = [];
  for (const L of rawLayers) {
    if (L && MACROS[L.type] && motion) { const exp = MACROS[L.type](L, 120); pre.push({ macro: true, layers: exp, need: (exp.lastArrival || 0) + 3.5 }); }
    else if (L && L.type === 'elemento') { const exp = elementLayers(L, DW, DH); pre.push({ macro: true, layers: exp, need: exp.need || 0 }); }
    else if (L && (L.type === 'fases' || L.type === 'tabla') && motion) {
      const tmp = normalizeLayer(L, true, DW, DH, 120);
      const td = tmp ? (L.type === 'fases' ? phaseTiming(tmp).dur : tableTiming(tmp).dur) : 2;
      pre.push({ macro: false, L, need: num(L.end, 0) || (num(L.start, 0) + td) });
    }
    else if (L && isMediaType(L.type) && motion) {
      const it = mediaOf(L, media);
      pre.push({ macro: false, L, need: it ? mediaSpan(L, it).end : 0 });
    }
    else if (L && L.type === 'subtitulos' && motion) {
      const c = normalizeCues(L.cues ?? L.frases, 120).cues, last = c.length ? c[c.length - 1].hasta : 0;
      pre.push({ macro: false, L, need: num(L.end, 0) || num(L.start, 0) + last + .5 });
    }
    else pre.push({ macro: false, L, need: num(L && L.end, 0) || num(L && L.start, 0) + 2 });
  }
  if (!Number.isFinite(dur)) dur = clamp(Math.max(4, ...pre.map(p => p.need)), 1, MAX_DUR);
  const layers = [];
  for (const p of pre) {
    if (p.macro) { for (const L of p.layers) { const n = normalizeLayer(Object.assign({}, L, { end: L.end > 100 ? dur : L.end }), motion, DW, DH, dur); if (n) layers.push(n); } }
    else { const n = normalizeLayer(p.L, motion, DW, DH, dur, media, kitEscena); if (n) layers.push(n); }
  }
  if (motion) { cleanLinks(layers); markSilent(layers); }
  const MD = D.motionDoc, TD = D.thumbDoc;
  const tracks = motion ? sanitizeTracks(e.tracks) : undefined;
  const transcripciones = motion ? sanitizeTranscripciones(e.transcripciones, media) : [];
  // el formato solo se guarda si no es el de siempre (16:9) y la salida en 4K solo si se pide: las escenas de antes no cambian
  if (motion) { const doc = { ...(DW !== W || DH !== H ? { aspect: oneOf(e.aspect, ASPECTS.map(a => a[0]), '16:9') } : {}), ...(e.outRes === '4k' ? { outRes: '4k' } : {}), ...(kitEscena && kitEscena !== KIT_DEFECTO ? { kit: kitEscena } : {}), bg: oneOf(e.bg, Object.keys(BG), MD.bg), dim: num(e.dim, MD.dim, 0, .8), bgColor: col(e.bgColor, MD.bgColor), dur, fps: oneOf(+e.fps, [25, 30, 50, 60], MD.fps), file: str(e.file, '').replace(/[^\w\-.]/g, '_'), ...(media.length ? { media } : {}), ...(transcripciones.length ? { transcripciones } : {}), ...(tracks ? { tracks } : {}), layers }; const moved = assignPistas(doc, layers); ensureTracks(doc); separateOverlaps(doc, [], moved); return doc; }
  return { bgType: oneOf(e.bgType, ['color', 'gradient'], TD.bgType), bg1: col(e.bg1, TD.bg1), bg2: col(e.bg2, TD.bg2), bgAngle: num(e.bgAngle, TD.bgAngle, 0, 360), showSafe: true, showGrid: false, outSize: oneOf(String(e.outSize), ['1280', '1920', '2560'], '1280'), file: str(e.file, '').replace(/[^\w\-.]/g, '_'), layers };
}

export { sanitizeMedia, normalizeKeys, HEX, col, num, oneOf, str, clockOrNum, normalizeLayer, saneaShortVideo, timelineLayers, MACROS, rutaLayers, elementLayers, buildElement, layerRef, findLayers, applyEdits, withVariants, normalizeScene };
