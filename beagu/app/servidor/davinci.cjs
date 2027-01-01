'use strict';
/* El guion de montaje, montado dentro de DaVinci Resolve (el «montador», 22/12/2026). Son dos archivos:
   1. montaje.otio: los cortes (V1 lo que se cuenta, V2 los recursos sin sonido) y los acercamientos, hechos con el Dynamic Zoom y el Transform del propio DaVinci
      para que el usuario los retoque en el Inspector y no pesen (con Fusion su tarjeta de 4 GB se ahoga).
   2. «Beagu Studio.lua» en el menú Workspace › Scripts de DaVinci: importa ese archivo y pone lo que el .otio no sabe llevar: transiciones, rótulos y marcadores.
   La versión gratuita solo ejecuta scripts desde su menú, en Lua, y sin leer ni escribir archivos: por eso el script lleva los datos dentro y se escribe de nuevo cada vez.
   Todo comprobado en DaVinci Resolve 21.2.1 gratuito (medidas y nombres de las transiciones incluidos). */
const fs = require('node:fs');
const path = require('node:path');
const B = require('./brutos.cjs'), PRE = require('./premontaje.cjs');

const SCRIPT = 'Beagu Studio.lua'; // en el menú sale sin la extensión
/* transición del guion -> la de DaVinci: [nombre, categoría, segundos] */
const EN_DAVINCI = { fundido: ['Cross Dissolve', 'simple', .5], negro: ['Dip To Color Dissolve', 'simple', .7], destello: ['Brightness Flash', 'fusion', .4], zoom: ['Crash Zoom', 'fusion', .45], latigazo: ['Stretch Blur', 'fusion', .4], empuje: ['Push', 'simple', .4], barrido: ['Edge Wipe', 'simple', .5], circulo: ['Oval Iris', 'simple', .5] };
const LIMITES = { transformationZoomX: [0, 100], transformationZoomY: [0, 100], transformationPan: [-4, 4], transformationTilt: [-4, 4], dynamicZoomScale: [.01, 100] }; // van con cada valor, o DaVinci avisa de que está fuera de rango
const GOLPE = 1.14; // ampliación del acercamiento en el corte
const CADENCIAS = [[24000 / 1001, '23.976'], [24, '24'], [25, '25'], [30000 / 1001, '29.97'], [30, '30'], [50, '50'], [60000 / 1001, '59.94'], [60, '60']];
const limitar = (v, a, b) => Math.max(a, Math.min(b, v)), r4 = v => Math.round(v * 1e4) / 1e4;
const cuanto = seg => limitar(.03 + .012 * seg, .05, .14); // lo que se acerca o se aleja según lo que dura

/** la cadencia del montaje: la que más segundos ocupa entre los clips (59 -> 59,94) */
function cadenciaDe(usos) {
  const m = new Map(); for (const [fps, seg] of usos) { const c = CADENCIAS.reduce((b, x) => (Math.abs(x[0] - fps) < Math.abs(b[0] - fps) ? x : b)); m.set(c, (m.get(c) || 0) + seg); }
  return [...m].sort((a, b) => b[1] - a[1])[0][0];
}
/** un rótulo largo, en dos líneas: por el «·» si lo tiene cerca del medio y, si no, por el hueco más centrado */
function enLineas(t, max = 34) {
  if (t.length <= max || t.includes('\n')) return t;
  const lejos = i => Math.abs(i - t.length / 2), cerca = re => [...t.matchAll(re)].map(m => m.index).sort((a, b) => lejos(a) - lejos(b))[0], punto = cerca(/\s+·\s/g), i = punto !== undefined && lejos(punto) < t.length * .3 ? punto : cerca(/\s+/g);
  return i === undefined ? t : t.slice(0, i).replace(/\s*·$/, '') + '\n' + t.slice(i).trim().replace(/^·\s*/, '');
}

/** Lógica pura: el guion en fotogramas del montaje. tramos: los de guion.enOrden; infos: Map(nombre de clip -> PRE.sondear); caras: Map('clip@segundo del trozo' -> [x, y] en fracciones).
 *  -> { titulo, fps, fpsTexto, w, h, total, v1, v2: [{ info, src, dur, en, zoom? }], trans, rotulos, marcas, avisos } */
function planear(tramos, infos, { titulo = 'Guion', caras = new Map() } = {}) {
  const [fps, fpsTexto] = cadenciaDe(tramos.flatMap(t => [[infos.get(t.clip).fps, t.dur], ...(t.encima || []).map(e => [infos.get(e.clip).fps, e.dur])]));
  const F = s => Math.round(s * fps), tope = i => Math.max(1, Math.floor(i.dur * fps)), alto = Math.max(...tramos.map(t => infos.get(t.clip).h));
  const v1 = [], v2 = [], trans = [], rotulos = [], marcas = [], avisos = []; let en = 0;
  const trozo = (info, de, dur) => { const src = limitar(F(de), 0, tope(info) - 1); return { info, src, dur: limitar(dur, 1, tope(info) - src) }; };
  /* acercarse a un punto p sin que ese punto se mueva de su sitio (así no se sale nunca del cuadro) */
  const dinamico = (s0, s1, p) => ({ de: r4(s0), a: r4(s1), centro: s => [r4((p[0] - .5) * (1 - s)), r4((.5 - p[1]) * (1 - s))] });
  const recorrido = (ef, seg) => { const z = 1 - cuanto(seg); return ef === 'acercar' ? [1, z] : [z, 1]; };
  let ampliado = false;
  for (const t of tramos) {
    const info = infos.get(t.clip), ini = en, primero = v1.length, ant = v1[primero - 1];
    const sigue = ant && ant.info === info && Math.abs(F(t.trozos[0][0]) - ant.src - ant.dur) < 10 * fps; // el mismo plano que antes del corte
    let hecho = 0, golpe = !(sigue && ampliado); ampliado = false;
    for (const [de, a] of t.trozos) {
      const c = { ...trozo(info, de, Math.max(1, F(a - de))), en }, p = caras.get(`${t.clip}@${de}`) || [.5, t.habla ? .42 : .5];
      if (t.efecto === 'golpe') { if (golpe) c.zoom = { fijo: GOLPE, x: r4((.5 - p[0]) * (GOLPE - 1)), y: r4((p[1] - .5) * (GOLPE - 1)) }; ampliado = golpe; golpe = !golpe; }
      else if (t.efecto) { const [z0, z1] = recorrido(t.efecto, t.dur), q = s => z0 + (z1 - z0) * limitar(s / t.dur, 0, 1); c.zoom = dinamico(q(hecho), q(hecho + a - de), p); }
      v1.push(c); en += c.dur; hecho += a - de;
    }
    // recursos: pegados a los cortes cuando casi coinciden, para que no asome un fotograma suelto de lo de debajo
    const cortes = [...v1.slice(primero).map(c => c.en), en], pegar = f => { const c = cortes.reduce((b, x) => (Math.abs(x - f) < Math.abs(b - f) ? x : b)); return Math.abs(c - f) <= Math.max(3, fps * .14) ? c : Math.min(f, en); };
    for (const e of t.encima || []) {
      const ie = infos.get(e.clip), u = v2[v2.length - 1], fin = pegar(ini + F(e.en + e.dur)); let de = pegar(ini + F(e.en));
      if (u && de < u.en + u.dur) de = u.en + u.dur; else if (u && de > ini && de - u.en - u.dur < fps * .3) { u.dur = Math.min(de - u.en, tope(u.info) - u.src); if (u.en + u.dur < de) de = u.en + u.dur; }
      if (fin - de < 6) continue;
      const c = { ...trozo(ie, e.de, fin - de), en: de }; if (e.efecto === 'acercar' || e.efecto === 'alejar') c.zoom = dinamico(...recorrido(e.efecto, e.dur), [.5, .5]); v2.push(c);
    }
    if (t.transicion && ant && EN_DAVINCI[t.transicion]) trans.push({ tipo: t.transicion, corte: ini, n: primero });
    if (t.rotulo) rotulos.push({ texto: enLineas(t.rotulo), en: ini + F(.3), dur: F(limitar(1.2 + .3 * t.rotulo.split(/\s+/).length, 2.2, 4.5)), fin: en });
    if (t.bloque) marcas.push({ en: ini, color: 'Blue', nombre: t.bloque, nota: '' });
    if (t.nota) marcas.push({ en: ini, color: 'Yellow', nombre: 'Nota', nota: t.nota });
    if ((t.avisos || []).some(a => a.includes('privado'))) marcas.push({ en: ini, color: 'Red', nombre: 'REVISAR: puede ser algo privado', nota: t.texto.slice(0, 200) });
  }
  rotulos.forEach((r, i) => { const sig = rotulos[i + 1]; r.dur = Math.min(Math.max(Math.min(r.dur, r.fin - r.en), F(2.2)), en - r.en, sig ? sig.en - r.en - 2 : Infinity); delete r.fin; });
  const usados = new Set(); for (const m of marcas) { while (usados.has(m.en)) m.en++; usados.add(m.en); } // DaVinci solo admite un marcador por fotograma
  /* cada transición, donde se ve: en el recurso de V2 si tapa el corte (por un lado o por el otro) y, si no, en V1. Usa imagen de antes y de después del corte: si el vídeo no la tiene, se acorta */
  const lista = trans.map(x => {
    const entra2 = v2.findIndex(c => c.en === x.corte), sale2 = v2.findIndex(c => c.en + c.dur === x.corte), quiere = F(EN_DAVINCI[x.tipo][2]);
    const antes = c => c.src, despues = c => tope(c.info) - c.src - c.dur; let r, dur;
    if (entra2 >= 0 && sale2 < 0) { const c = v2[entra2]; r = { pista: 2, n: entra2, lado: 'start', sitio: 'left' }; dur = Math.min(quiere, antes(c), v1[x.n - 1].dur); }
    else if (sale2 >= 0 && entra2 < 0) { const c = v2[sale2]; r = { pista: 2, n: sale2, lado: 'end', sitio: 'right' }; dur = Math.min(quiere, despues(c), v1[x.n].dur); }
    else { const L = entra2 >= 0 ? v2 : v1, n = entra2 >= 0 ? entra2 : x.n, c = L[n], u = entra2 >= 0 ? v2[sale2] : v1[n - 1]; r = { pista: L === v2 ? 2 : 1, n, lado: 'start', sitio: 'center' }; dur = Math.min(quiere, 2 * antes(c), 2 * despues(u), c.dur, u.dur); }
    if (dur < 4) { avisos.push(`La transición «${x.tipo}» del segundo ${Math.round(x.corte / fps)} no cabe: el vídeo no tiene imagen de sobra en ese corte.`); return null; }
    const [nombre, categoria] = EN_DAVINCI[x.tipo]; return { ...r, nombre, categoria, dur: Math.round(dur), en: x.corte };
  }).filter(Boolean);
  const [w, h] = alto >= 2000 ? [3840, 2160] : alto >= 1400 ? [2560, 1440] : [1920, 1080];
  const caben = rotulos.filter(r => r.dur >= 12 || (avisos.push(`El rótulo «${r.texto.replace('\n', ' ')}» no cabe: su tramo es demasiado corto.`), false));
  return { titulo, fps, fpsTexto, w, h, total: en, v1, v2, trans: lista, rotulos: caben, marcas, avisos };
}

/* ---------- montaje.otio ---------- */
/** el plan como OpenTimelineIO, con los efectos tal como los escribe DaVinci al exportar (metadatos Resolve_OTIO) */
function otio(p) {
  const d = v => (Array.isArray(v) ? v.map(d) : `~${Number.isInteger(v) ? v + '.0' : v}~`); // DaVinci rechaza el archivo entero si estos números no llevan decimales («60.0», no «60»)
  const T = (v, rate = p.fps) => ({ OTIO_SCHEMA: 'RationalTime.1', rate: d(rate), value: d(v) }), R = (de, dur, rate) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: T(de, rate), duration: T(dur, rate) });
  const par = (id, tipo, base, valor, claves) => ({ 'Parameter ID': id, 'Variant Type': tipo, 'Default Parameter Value': tipo === 'UInt' ? base : d(base), 'Parameter Value': tipo === 'UInt' ? valor : d(valor), ...(claves ? { 'Key Frames': claves } : {}), ...(LIMITES[id] ? { minValue: d(LIMITES[id][0]), maxValue: d(LIMITES[id][1]) } : {}) });
  const efecto = (nombre, tipo, params) => ({ OTIO_SCHEMA: 'Effect.1', name: '', effect_name: 'Resolve Effect', metadata: { Resolve_OTIO: { 'Display Type': 1, 'Effect Name': nombre, Enabled: true, Name: nombre, Parameters: params, Type: tipo } } });
  const zoom = c => {
    const z = c.zoom; if (!z) return [];
    if (z.fijo) return [efecto('Transform', 2, [par('transformationZoomX', 'Double', 1, z.fijo, {}), par('transformationZoomY', 'Double', 1, z.fijo, {}), par('transformationPan', 'Double', 0, z.x, {}), par('transformationTilt', 'Double', 0, z.y, {})])];
    const k = (v0, v1, tipo) => ({ [String(-c.src)]: { Value: d(v0), 'Variant Type': tipo }, [String(1000 - c.src)]: { Value: d(v1), 'Variant Type': tipo } }); // el tramo entero son 1000 pasos, contados desde el principio del vídeo
    return [efecto('Dynamic Zoom', 59, [par('dynamicZoomEase', 'UInt', 0, 0), par('dynamicZoomCenter', 'POINTF', [0, 0], [0, 0], k(z.centro(z.de), z.centro(z.a), 'POINTF')), par('dynamicZoomScale', 'Double', 1, 1, k(z.de, z.a, 'Double'))])];
  };
  const clip = (c, meta, efectos) => {
    const tc = PRE.tcFrames(c.info), aqui = Math.round(tc / c.info.fps * p.fps); // DaVinci busca el trozo por el código de tiempo del archivo
    return { OTIO_SCHEMA: 'Clip.2', name: c.info.nombre, metadata: { Resolve_OTIO: meta }, source_range: R(aqui + c.src, c.dur), effects: efectos, markers: [], enabled: true, active_media_reference_key: 'DEFAULT_MEDIA',
      media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', name: c.info.nombre, metadata: {}, available_image_bounds: null, target_url: path.resolve(c.info.file), available_range: R(tc, c.info.frames, c.info.fps) } } };
  };
  const pista = (kind, name, items, hacer) => { // los huecos entre clips son «Gap»
    const children = []; let t = 0;
    items.forEach((c, i) => { if (c.en > t) children.push({ OTIO_SCHEMA: 'Gap.1', name: '', metadata: {}, source_range: R(0, c.en - t), effects: [], markers: [], enabled: true }); children.push(hacer(c, i)); t = c.en + c.dur; });
    return { OTIO_SCHEMA: 'Track.1', name, kind, metadata: { Resolve_OTIO: { Locked: false, ...(kind === 'Audio' ? { 'Audio Type': 'Stereo', SoloOn: false } : {}) } }, source_range: null, effects: [], markers: [], enabled: true, children };
  };
  const canales = n => Array.from({ length: Math.min(2, n) }, (_, i) => ({ 'Source Channel ID': i, 'Source Track ID': 0 })), son = p.v1.map((c, i) => [c, i]).filter(([c]) => c.info.audio), grupo = new Map(son.map(([c, i]) => [c, i + 1]));
  return JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', name: p.titulo, metadata: { Resolve_OTIO: { 'Resolve OTIO Meta Version': '1.0' } }, global_start_time: T(3600 * Math.round(p.fps)),
    tracks: { OTIO_SCHEMA: 'Stack.1', name: '', metadata: {}, source_range: null, effects: [], markers: [], enabled: true, children: [
      pista('Video', 'Video 1', p.v1, c => clip(c, grupo.has(c) ? { 'Link Group ID': grupo.get(c) } : {}, zoom(c))),
      ...(p.v2.length ? [pista('Video', 'Video 2', p.v2, c => clip(c, {}, zoom(c)))] : []),
      ...(son.length ? [pista('Audio', 'Audio 1', son.map(([c]) => c), c => clip(c, { Channels: canales(c.info.audio.canales), 'Link Group ID': grupo.get(c) }, []))] : []),
    ] } }).replace(/"~(-?[\d.]+)~"/g, '$1');
}

/* ---------- el script ---------- */
/** un valor de JavaScript escrito en Lua */
function lua(v) {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return '"' + v.replace(/[\\"]/g, '\\$&').replace(/\r?\n/g, '\\n').replace(/[\x00-\x1f\x7f]/g, c => '\\' + String(c.charCodeAt(0)).padStart(3, '0')) + '"';
  if (Array.isArray(v)) return '{ ' + v.map(lua).join(', ') + ' }';
  return '{ ' + Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${k} = ${lua(x)}`).join(', ') + ' }';
}
const CUERPO = path.join(__dirname, 'davinci.lua');
/** el script entero: servidor/davinci.lua con los datos del montaje dentro */
function script(p, archivoOtio) {
  const datos = { titulo: p.titulo, carpeta: 'Beagu · ' + p.titulo, otio: archivoOtio, videos: [...new Set([...p.v1, ...p.v2].map(c => path.resolve(c.info.file)))], fps: r4(p.fps), fpsTexto: p.fpsTexto, w: p.w, h: p.h, total: p.total, v1: p.v1.length, v2: p.v2.length, trans: p.trans, rotulos: p.rotulos, marcas: p.marcas, avisos: p.avisos };
  const c = fs.readFileSync(CUERPO, 'utf8').replace(/\r\n/g, '\n'), hueco = 'local D = nil -- DATOS\n'; if (!c.includes(hueco)) throw new Error('A servidor/davinci.lua le falta la línea de los datos.');
  return c.replace(hueco, () => `local D = ${lua(datos)}\n`);
}
/** la carpeta del menú Workspace › Scripts de DaVinci (vale para todas sus páginas); null si DaVinci no está en este ordenador */
function carpetaScripts() {
  const l = process.env.BEAGU_DAVINCI_SCRIPTS !== undefined ? [process.env.BEAGU_DAVINCI_SCRIPTS] : process.platform === 'win32' ? [process.env.PROGRAMDATA && path.join(process.env.PROGRAMDATA, 'Blackmagic Design', 'DaVinci Resolve', 'Fusion', 'Scripts', 'Utility')] : [];
  return l.filter(Boolean).find(d => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } }) || null;
}

/* ---------- caras: hacia dónde se acerca ---------- */
/** Map('clip@segundo' -> [x, y]) de los tramos con acercamiento donde sale alguien. Mira las miniaturas del separador (no abre los vídeos); sin detector o sin cara, no pone nada */
async function carasDe(app, ficha, tramos) {
  const raiz = B.dirDe(app, ficha.id);
  const pide = tramos.filter(t => t.efecto && t.habla).flatMap(t => t.trozos.map(([de, a]) => {
    const c = ficha.clips.find(x => x.nombre === t.clip), m = c && c.minis.length ? c.minis.reduce((b, x) => (Math.abs(x[1] - (de + a) / 2) < Math.abs(b[1] - (de + a) / 2) ? x : b)) : null;
    return m && { k: `${t.clip}@${de}`, f: path.relative(raiz, path.join(app, c.min, `${m[0]}.jpg`)) };
  })).filter(Boolean).slice(0, 400), out = new Map(); if (!pide.length) return out;
  const det = await B.detector(app); if (!det) return out;
  try {
    const r = await require('./ffmpeg.cjs').run(det.exe, [...det.pre, path.join(__dirname, 'caras.py'), det.modelo, raiz, ...pide.map(x => x.f)], { timeout: 60000 });
    if (r.code === 0) JSON.parse(r.stdout.toString('utf8')).forEach((c, i) => { if (c) out.set(pide[i].k, c); });
  } catch (e) { /* sin caras: el acercamiento va al centro */ }
  return out;
}

/** Deja el montaje listo para lanzarlo desde DaVinci. No abre DaVinci ni exporta nada. -> { menu (nombre en el menú o null), nuevo (true: DaVinci tiene que arrancar otra vez para verlo), otio, tramos, recursos, transiciones, rotulos, duracion, fps, avisos } */
async function preparar(app, id, { version } = {}) {
  const G = require('./guion.cjs'), g = B.leerJson(G.archivo(app, id)); if (!g) throw new Error('Todavía no hay guion de estos brutos.');
  const tramos = G.enOrden(g), ficha = B.leer(app, id, { version }), infos = new Map(); if (!tramos.length) throw new Error('El guion no tiene ningún tramo.');
  const nombres = [...new Set(tramos.flatMap(t => [t.clip, ...(t.encima || []).map(e => e.clip)]))];
  await Promise.all(nombres.map(async n => { const f = B.archivoDe(app, id, n); if (!f) throw new Error(`Falta el vídeo «${n}»: ¿se ha movido la carpeta de los brutos?`); infos.set(n, await PRE.sondear(f)); }));
  const p = planear(tramos, infos, { titulo: g.titulo, caras: await carasDe(app, ficha, tramos) }), archivo = path.join(B.dirDe(app, id), 'montaje.otio'), dir = carpetaScripts();
  fs.writeFileSync(archivo, otio(p), 'utf8');
  let nuevo = false; if (dir) { const f = path.join(dir, SCRIPT); nuevo = !fs.existsSync(f); fs.writeFileSync(f, script(p, archivo), 'utf8'); }
  return { menu: dir ? SCRIPT.replace(/\.lua$/, '') : null, nuevo, otio: archivo, tramos: p.v1.length, recursos: p.v2.length, transiciones: p.trans.length, rotulos: p.rotulos.length, duracion: Math.round(p.total / p.fps * 10) / 10, fps: p.fpsTexto, avisos: p.avisos };
}

module.exports = { preparar, planear, otio, script, lua, enLineas, cadenciaDe, carpetaScripts, carasDe, EN_DAVINCI, SCRIPT, GOLPE };
