// Fase G (conector 3.18.1): crear_short_proyecto deja las piezas del kit de marca como las construye la app (título de arriba y lugar o ruta),
// la capa de subtítulos idéntica a la de «Subtitular pista» (con `ref` y `auto` para «Actualizar subtítulos») y la transcripción de la copia desplazada.
// Sin vídeos de prueba: las comprobaciones con archivos usan archivos de relleno.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
const TR = require('../servidor/transcripciones.cjs');
const WH = require('../servidor/whisper.cjs');
const SUBT = require('../servidor/subtitular.cjs');
let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fgs-'));
  fs.mkdirSync(path.join(dir, 'app', 'medios'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); });
const cache = () => TR.dirDe(path.join(dir, 'app'));
const P = (texto, desde, hasta) => ({ texto, desde, hasta });
const archivo = (nombre, carpeta = path.join(dir, 'app', 'medios')) => { const f = path.join(carpeta, nombre); fs.mkdirSync(carpeta, { recursive: true }); fs.writeFileSync(f, 'x'.repeat(100 + nombre.length)); return f; };
/** una transcripción «hecha por la app» del original (palabras cada 0,5 s) */
function transcripcionOriginal(file, desde, hasta, texto) {
  const id = TR.identidad(file), ws = texto.split(' ').map((t, i) => P(t, desde + .5 + i * .5, desde + 1 + i * .5));
  const fr = [{ desde: ws[0].desde, hasta: ws[ws.length - 1].hasta, texto, palabras: ws }];
  const r = { idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', segundosDeProceso: 1, duracion: hasta - desde, desde, vocabulario: '', voz: [[desde + .5, desde + 5]], segmentos: fr, frases: fr };
  TR.guardar(cache(), id, TR.clave(id, { desde, hasta, idioma: 'es', modelo: 'large-v3', version: WH.VERSION }), r, { version: WH.VERSION, aSrt: WH.aSrt });
  return fr[0];
}

test('conector 3.18.1: la copia recibe la transcripción del original, desplazada −N s, recortada y con la clave de la app', () => {
  const c = C(), original = archivo('bruto.mp4', path.join(dir, 'videos')), copia = archivo('short-prueba.mp4');
  transcripcionOriginal(original, 0, 60, 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce');
  // la copia es el trozo 2–12 s del original (dura 10 s): las palabras de 0,5 + k·0,5 s del original pasan a −2 s
  const ents = c.transcripcionDeCopia(original, copia, 2, 10);
  expect(ents).toHaveLength(1);
  const e = ents[0], id = TR.identidad(copia);
  expect(e.clave).toBe(TR.clave(id, { desde: 0, hasta: 10, idioma: 'es', modelo: 'large-v3', version: WH.VERSION, vocab: '' }));
  expect(e).toMatchObject({ desde: 0, hasta: 10 });
  const h = TR.cabecera(e.json); expect(h).toMatchObject({ archivo: path.resolve(copia), tam: id.tam, mtime: id.mtime, version: WH.VERSION, idioma: 'es', modelo: 'large-v3', desde: 0, duracion: 10 });
  const ws = e.r.frases.flatMap(f => f.palabras);
  expect(ws[0]).toEqual(P('cuatro', 0, 0.5)); // «cuatro» sonaba en 2–2,5 s del original; «tres» (1,5–2) queda fuera de la copia
  expect(ws.map(w => w.texto)).toEqual(['cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce']);
  expect(Math.min(...ws.map(w => w.desde))).toBeGreaterThanOrEqual(0); expect(Math.max(...ws.map(w => w.hasta))).toBeLessThanOrEqual(10);
  expect(e.r.voz[0][0]).toBeGreaterThanOrEqual(0); expect(e.r.segmentos.length).toBe(1); expect(e.r.notaClaude).toContain('desplazada −2 s');
  expect(fs.existsSync(e.srt)).toBe(true);
  // los tiempos de la app: se leen con palabrasDe, y volver a pedirlo no duplica nada
  expect(TR.palabrasDe(ents).length).toBe(ws.length);
  expect(c.transcripcionDeCopia(original, copia, 2, 10)).toHaveLength(1);
  expect(fs.readdirSync(cache()).filter(f => f.startsWith('short-prueba-') && f.endsWith('.json'))).toHaveLength(1);
  // sin transcripción del original: nada
  expect(c.transcripcionDeCopia(archivo('otro.mp4', path.join(dir, 'videos')), archivo('short-otra.mp4'), 0, 10)).toEqual([]);
});

test('conector 3.18.1: título de arriba y lugar o ruta tienen la forma de las piezas de la app (campos y medidas)', async ({ page }) => {
  const c = C(), t0 = { texto: 'Mi entrenamiento en *tres fases*', s: 1, e: 8, x: 0.5, y: 0.19, size: 56, estilo: 'caja', fill: '#FFFFFF', caja: '#E62117', alinear: 'centro', borde: null };
  const t1 = { texto: 'km 3,8', texto2: '1.654 m', s: 0.5, e: 4, x: 0.05, y: 0.56, size: 67, estilo: 'lugar', fill: '#FFFFFF', caja: null, alinear: 'izquierda', borde: null, xDado: false };
  const tit = c.tituloArribaShort(t0), lug = c.lugarShort(t1), titApp = c.tituloArribaShort({ ...t0, y: 0.11 }); // la app lo coloca por defecto al 11 %
  expect(tit).toHaveLength(1); expect(lug.map(L => L.name)).toEqual(['Panel', 'Perfil', 'Cumbre', 'Nombre', 'Raya', 'Altitud o zona']);
  expect(tit[0]).toMatchObject({ box: true, boxLines: true, boxColor: '#0B4250', boxDash: '#6FE7F2', boxDy: 0.02, weight: 700, font: 'Bricolage Grotesque', fill: '#EEFAFC', inAnim: 'rise', hlIdxs: [3, 4] });
  expect(lug[0]).toMatchObject({ shape: 'rect', fill: '#062831', opacity: 0.82 }); expect(lug[1].shape).toBe('perfil-mini'); expect(lug[2].shape).toBe('cumbre');
  expect(lug[5]).toMatchObject({ font: 'IBM Plex Mono', weight: 500, fill: '#6FE7F2', text: '1.654 m' });
  // el título arranca hacia el 19 % del alto (la y del rótulo es el borde de arriba del bloque)
  expect(tit[0].y).toBeGreaterThan(1920 * 0.19); expect(tit[0].y).toBeLessThan(1920 * 0.19 + 56 * 1.62 * 2);

  // lo mismo que construye la app (marca-piezas.js › piezaLayers): mismos campos y casi los mismos números (la app mide el texto en el navegador, con kerning)
  await abrirApp(page, 'motion');
  const app = await page.evaluate(async () => {
    const f = await import('/src/engine/fonts.js'); await f.fontsReady;
    const { piezaLayers } = await import('/src/model/marca-piezas.js');
    return { tit: piezaLayers('tituloArriba', 1, 1080, 1920, { titulo: 'Mi entrenamiento en *tres fases*' }, 7), lug: piezaLayers('lugar', 0.5, 1080, 1920, { nombre: 'km 3,8', debajo: '1.654 m' }, 3.5) };
  });
  const cerca = (a, b, tol) => (typeof a === 'number' ? Math.abs(a - b) <= tol : JSON.stringify(a) === JSON.stringify(b));
  const compara = (mia, suya, nombre) => {
    for (const [k, v] of Object.entries(mia)) {
      if (['pista', 'start', 'end'].includes(k)) continue;
      expect(suya[k], `${nombre}.${k}`).toBeDefined();
      const tol = ['x', 'y', 'w', 'h'].includes(k) ? Math.max(6, Math.abs(suya[k]) * 0.02) : ['boxH', 'boxDy', 'riseY', 'spacing', 'boxPadX', 'boxPadY', 'boxRadius', 'radius', 'hlAt'].includes(k) ? 0.5 : 1e-6;
      expect(cerca(v, suya[k], tol), `${nombre}.${k}: ${JSON.stringify(v)} frente a ${JSON.stringify(suya[k])}`).toBe(true);
    }
  };
  compara(titApp[0], app.tit[0], 'título');
  lug.forEach((L, i) => { expect(L.name).toBe(app.lug[i].name); compara(L, app.lug[i], L.name); });
});

/* capa de subtítulos como la de «Subtitular pista» */
function escenaSubtitulos() {
  const c = C(), rel = 'medios/short-prueba.mp4';
  const palabras = [P('Hola', 0.5, 0.9), P('a', 0.9, 1), P('todos,', 1, 1.5), P('esto', 2, 2.4), P('es', 2.4, 2.5), P('una', 2.5, 2.7), P('prueba', 2.7, 3.3), P('de', 6, 6.2), P('subtítulos', 6.2, 7)];
  const layers = [{ type: 'audio', name: 'Sonido tramo 1', src: 'short-prueba', pista: 'A1', start: 0, end: 4, from: 0, vol: 1 }, { type: 'audio', name: 'Sonido tramo 2', src: 'short-prueba', pista: 'A1', start: 4, end: 7, from: 5.5, vol: 1 }];
  const sub = c.subtitulosComoLaApp({ dur: 7 }, layers, new Map([['short-prueba', rel]]), new Map([[rel, palabras]]), 'V2', 'pistaA1', null);
  const clips = layers.map(L => ({ src: rel, from: L.from, start: L.start, end: L.end, speed: 1 }));
  return { sub, layers, rel, cues: SUBT.subtitular(clips, () => palabras).cues };
}

test('conector 3.18.1: la capa de subtítulos es la que crea «Subtitular pista» y «Actualizar» conserva las correcciones a mano', async ({ page }) => {
  const { sub, layers, rel, cues } = escenaSubtitulos();
  expect(sub).toMatchObject({ type: 'subtitulos', name: 'Subtítulos de A1', font: 'Bricolage Grotesque', weight: 700, size: 76, fill: '#FFFFFF', strokeW: 0, shadow: true, shadowA: 0.6, shadowBlur: 23, shadowX: 0, shadowY: 2,
    shadows: [[0, 2.28, 3.04, 0.667], [0, 0, 22.8, 0.667], [0, 0, 60.8, 0.333]], lh: 1.08, align: 'center', spacing: -0.76, upper: false, wrapW: 972, hlStyle: 'color', hlColor: '#6FE7F2', inAnim: 'rise', inDur: 0.18, inEase: 'bezier', inBz: [0, 0, 0.58, 1], agrupa: true, x: 540, y: 1306, fuente: { pista: 'pistaA1', nombre: 'A1' } });
  expect(sub.cues[0]).toMatchObject({ texto: 'Hola a', ref: `${rel}:50.0`, auto: 'Hola a' });
  expect(sub.cues.every(q => q.ref && q.auto)).toBe(true);

  await abrirApp(page, 'motion');
  const r = await page.evaluate(async ({ sub, layers, cues }) => {
    const { normalizeScene } = await import('/src/model/scene.js'), { aplicarSubtitulosPista, capaDePista } = await import('/src/model/subtitles-pista.js');
    const media = [{ id: 'short-prueba', kind: 'video', name: 'short-prueba.mp4', file: 'medios/short-prueba.mp4', w: 1920, h: 1080, dur: 30 }];
    const tracks = [{ id: 'v1', kind: 'video', name: 'V1' }, { id: 'v2', kind: 'video', name: 'V2' }, { id: 'pistaA1', kind: 'audio', name: 'A1' }];
    // la capa de Claude tal como la guarda la app...
    const doc = normalizeScene({ aspect: '9:16', dur: 7, media, tracks, layers: [...layers, sub] }, 'motion');
    const mia = doc.layers.find(L => L.type === 'subtitulos');
    // ...y la que crea «Subtitular pista» sobre el mismo montaje
    const doc2 = normalizeScene({ aspect: '9:16', dur: 7, media, tracks, layers }, 'motion');
    const out = aplicarSubtitulosPista(doc2, doc2.tracks.find(t => t.name === 'A1'), cues);
    const suya = out.L, cuesMias = JSON.parse(JSON.stringify(mia.cues)), cuesSuyas = JSON.parse(JSON.stringify(suya.cues));
    // «Actualizar subtítulos» sobre la mía, con una frase corregida a mano
    const antes = mia.cues[1].texto; mia.cues[1].texto = 'FRASE CORREGIDA'; mia.cues[1].palabras = [{ texto: 'FRASE', desde: mia.cues[1].desde, hasta: mia.cues[1].hasta }, { texto: 'CORREGIDA', desde: mia.cues[1].desde, hasta: mia.cues[1].hasta }];
    const pista = doc.tracks.find(t => t.name === 'A1'), recuerda = capaDePista(doc, pista.id) === mia;
    const act = aplicarSubtitulosPista(doc, pista, cues);
    const claves = ['font', 'weight', 'size', 'fill', 'stroke', 'strokeW', 'shadow', 'shadowColor', 'shadowA', 'shadowBlur', 'shadowX', 'shadowY', 'shadows', 'lh', 'align', 'spacing', 'upper', 'wrapW', 'hlStyle', 'hlColor', 'inAnim', 'inDur', 'inEase', 'inBz', 'outAnim', 'idle', 'agrupa', 'x', 'y', 'start', 'end', 'name'];
    return { iguales: claves.filter(k => JSON.stringify(mia[k]) !== JSON.stringify(suya[k])).map(k => [k, mia[k], suya[k]]), cuesMias, cuesSuyas, fuente: [mia.fuente, suya.fuente.nombre], recuerda,
      conservadas: act.conservadas, texto: act.L.cues[1].texto, antes, refs: mia.cues.slice(0, 3).map(q => q.ref) };
  }, { sub, layers, cues });
  expect(r.iguales).toEqual([]); expect(r.cuesMias).toEqual(r.cuesSuyas);
  expect(r.fuente[0].nombre).toBe('A1'); expect(r.fuente[1]).toBe('A1'); expect(r.recuerda).toBe(true);
  expect(r.conservadas).toBe(1); expect(r.texto).toBe('FRASE CORREGIDA'); expect(r.antes).not.toBe('FRASE CORREGIDA');
});

test('conector 3.18.1: la app guarda los campos de la fase G que manda el conector (caja por línea, sombras, motivos, riseY…)', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { normalizeScene } = await import('/src/model/scene.js');
    const d = normalizeScene({ aspect: '9:16', dur: 6, layers: [
      { type: 'text', text: 'Hola mundo', box: true, boxLines: true, boxColor: '#0B4250', boxPadX: 30, boxPadY: 9, boxH: 1.2, boxDy: 0.02, boxA: 0.8, boxDash: '#6FE7F2', boxRadius: 20, hlIdxs: [1], weight: 700, shadows: [[0, 2, 3, 0.5]], riseY: 20, inAnim: 'rise' },
      { type: 'shape', shape: 'perfil-mini', w: 300, h: 40, strokeW: 3, riseY: 5 }, { type: 'shape', shape: 'linea-disc', w: 400, h: 4, dash: 12, gap: 8 },
      { type: 'subtitulos', font: 'Bricolage Grotesque', weight: 700, shadows: [[0, 0, 22.8, 0.667]], agrupa: true, cues: [{ texto: 'Hola', desde: 0, hasta: 1 }] },
    ] }, 'motion');
    const [t, p, l, s] = d.layers; return { t, p: [p.shape, p.strokeW, p.riseY], l: [l.shape, l.dash, l.gap], s: [s.shadows, s.agrupa, s.weight] };
  });
  expect(r.t).toMatchObject({ boxLines: true, boxPadX: 30, boxPadY: 9, boxH: 1.2, boxDy: 0.02, boxA: 0.8, boxDash: '#6FE7F2', hlIdxs: [1], hlStyle: 'color', weight: 700, shadows: [[0, 2, 3, 0.5]], riseY: 20, inAnim: 'rise' });
  expect(r.p).toEqual(['perfil-mini', 3, 5]); expect(r.l).toEqual(['linea-disc', 12, 8]); expect(r.s).toEqual([[[0, 0, 22.8, 0.667]], true, 700]);
});

test('conector 3.18.1: editar_animacion y crear_animacion aceptan los campos de la fase G (LAYER_KEYS) sin avisar de que se ignoran', () => {
  const c = C(), avisos = [];
  const texto = { box: true, boxLines: true, boxPadX: 30, boxPadY: 9, boxH: 1.2, boxDy: 0.02, boxA: 0.8, boxDash: '#6FE7F2', boxRadius: 20, shadows: [[0, 2, 3, 0.5]], hlIdxs: [1], hlStyle: 'color', hlColor: '#6FE7F2', hlAt: 0, hlDur: 0.01, weight: 700, riseY: 20, inAnim: 'rise', inEase: 'bezier', inBz: [0, 0, 0.58, 1] };
  avisos.push(...c.lintFields(texto, 'text', true, 'texto'));
  avisos.push(...c.lintFields({ weight: 700, shadows: [[0, 0, 22.8, 0.667]], agrupa: true, fuente: { pista: 'x', nombre: 'A1' }, inBz: [0, 0, 0.58, 1], inEase: 'bezier', inAnim: 'rise' }, 'subtitulos', true, 'subs'));
  avisos.push(...c.lintFields({ shape: 'linea-disc', dash: 12, gap: 8, riseY: 5 }, 'shape', true, 'forma'));
  expect(avisos).toEqual([]);
  expect(c.checkLayers([{ type: 'shape', shape: 'perfil-mini', w: 100, h: 20 }, { type: 'shape', shape: 'cumbre', w: 40, h: 40 }], { motion: true, items: [], media: [] })).toEqual([]);
});
