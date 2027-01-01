// Mejora H.3: subtítulos exactos (Whisper con DTW + detector de voz, ajustados a la voz) en UNA sola capa «subtitulos».
//  - precisión: con un vídeo de 74,6 s (tests/fixtures/subtitulos-largos.json) frente a la voz real y a ffmpeg silencedetect
//  - la capa: normalizeScene, dibujo de la frase activa (y nada en los silencios), resalte de la palabra, línea de tiempo
//  - el conector: crear_animacion/editar_animacion con el tipo subtitulos, y la caché de transcripciones con versión
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const W = require('../servidor/whisper.cjs');
const { medir } = require('./lib/precision-subtitulos.cjs');
const LARGO = require('./fixtures/subtitulos-largos.json');
const VAD = require('./fixtures/whisper-vad.json');

/* ------------------------------------------------------------------ precisión con un vídeo largo */
test('vídeo largo: antes los subtítulos iban tarde o pronto y se quedaban en los silencios; ahora empiezan y acaban con la voz', () => {
  const antes = medir(LARGO.antes, LARGO.voz), ahora = medir(LARGO.ahora, LARGO.voz);
  // antes (Whisper sin DTW ni VAD): errores de segundos al empezar, subtítulos en 45 s de silencio
  expect(antes.inicio.media).toBeGreaterThan(1); expect(antes.inicio.maxAntes).toBeGreaterThan(1);
  expect(antes.fin.maxDespues).toBeGreaterThan(1); expect(antes.segundosEnSilencio).toBeGreaterThan(30);
  // ahora: ninguna frase sale antes de oírse (±50 ms), acaban con la voz (+ el margen de 0,1 s) y no hay subtítulo en los silencios
  expect(ahora.sinFrase).toBe(0);
  expect(ahora.inicio.max).toBeLessThanOrEqual(.05); expect(ahora.inicio.media).toBeLessThanOrEqual(.03);
  expect(ahora.fin.maxDespues).toBeLessThanOrEqual(.1); expect(ahora.fin.max).toBeLessThanOrEqual(.15);
  expect(ahora.segundosEnSilencio).toBeLessThanOrEqual(.1);
  // el margen de las frases nunca pasa de 0,15 s sobre la voz afinada
  for (const f of LARGO.ahora) { const v = LARGO.vozAfinada.find(([a, b]) => f.hasta >= a && f.hasta <= b + .2); expect(v && f.hasta - v[1], f.texto).toBeLessThanOrEqual(.15 + 1e-6); }
});

test('vídeo largo contra ffmpeg silencedetect: ninguna frase se queda en un silencio más allá del margen', () => {
  const solape = frases => { let max = 0, total = 0; for (const f of frases) for (const [a, b] of LARGO.silencios) { const o = Math.min(f.hasta, b) - Math.max(f.desde, a); if (o > .01) { max = Math.max(max, o); total += o; } } return { max, total }; };
  const antes = solape(LARGO.antes), ahora = solape(LARGO.ahora);
  expect(antes.max).toBeGreaterThan(.5);
  expect(ahora.max).toBeLessThanOrEqual(.15); // silencedetect corta las colas flojas de las palabras: hasta 0,15 s = 0,1 de margen + 0,05 de cola
  expect(ahora.total).toBeLessThan(antes.total / 3);
});

test('las palabras del vídeo: ninguna en un silencio y los huecos de 0,3 s o más separan siempre las frases', () => {
  const R = require('./lib/precision-subtitulos.cjs').tramos(LARGO.voz, .05);
  for (const w of LARGO.palabrasAhora) expect(R.some(([a, b]) => w.desde >= a - .05 && w.desde <= b), `${w.texto} @${w.desde}`).toBe(true);
  for (let i = 1; i < LARGO.ahora.length; i++) {
    const p = LARGO.ahora[i - 1], c = LARGO.ahora[i];
    expect(c.desde, c.texto).toBeGreaterThanOrEqual(p.hasta - 1e-6); // no se pisan
    const huecoVoz = c.palabras[0].desde - p.palabras[p.palabras.length - 1].hasta;
    if (huecoVoz >= .3) expect(c.desde - p.hasta, `entre «${p.texto}» y «${c.texto}»`).toBeGreaterThanOrEqual(huecoVoz - .15 - 1e-6); // en la pausa no hay subtítulo (menos el margen)
  }
  // frases cortas, al estilo de las hechas a mano
  LARGO.ahora.forEach((f, i) => {
    expect(f.texto.length, f.texto).toBeLessThanOrEqual(42); expect(f.palabras.length).toBeLessThanOrEqual(7);
    // no acaba en «de», «la», «y»… salvo que lo siga una pausa (ahí la voz manda y no se puede pasar la palabra a la frase de después del silencio)
    const sig = LARGO.ahora[i + 1], pausa = sig ? sig.palabras[0].desde - f.palabras[f.palabras.length - 1].hasta : Infinity;
    if (/ (de|la|que|el|y|a)$/i.test(f.texto)) expect(pausa, f.texto).toBeGreaterThanOrEqual(.3);
  });
});

test('la salida real de whisper-cli con --vad y DTW (tiempos en el audio recortado) se devuelve al audio original y se ajusta a la voz', () => {
  const v = W.leerVad(VAD.vad);
  expect(v.hay).toBe(true); expect(v.voz).toHaveLength(14); expect(v.voz[0]).toEqual([0.93, 1.31]);
  expect(v.mapa(0.3)).toBeCloseTo(1.23, 2); // 0,3 s del audio recortado = 0,3 s después de que empiece el primer tramo
  expect(v.mapa(0.5)).toBeCloseTo(1.41, 2); // en el hueco que whisper deja entre tramos no hay voz: no pasa del final del tramo (+0,1 s)
  expect(v.mapa(0.7)).toBeCloseTo(2.07, 2); // ya en el segundo tramo (empieza en 0,58 del recortado = 1,95 del original)
  expect(v.mapa(20.5)).toBeCloseTo(70.98 + .05, 1); // el penúltimo tramo está a 70,98 s del original
  const seg = W.leerSalida(VAD.json, 0, { mapa: v.mapa });
  const crudas = seg.flatMap(s => s.palabras);
  expect(crudas[0].texto).toBe('Bueno,'); expect(crudas[0].desde).toBeCloseTo(1.11, 1); // con DTW, no 0,04 como decía el segmento
  const palabras = W.ajustarAVoz(crudas, v.voz);
  expect(palabras[0].desde).toBe(0.93); // la primera palabra de un tramo empieza cuando empieza la voz
  const f = W.frasesCortas(palabras);
  const m = medir(f, LARGO.voz);
  expect(m.sinFrase).toBe(0); expect(m.inicio.max).toBeLessThanOrEqual(.03); expect(m.fin.maxDespues).toBeLessThanOrEqual(.1 + 1e-6); expect(m.segundosEnSilencio).toBe(0);
  // sin los tramos de voz (sin el modelo Silero), no inventa nada: solo tiempos coherentes
  const sinVoz = W.ajustarAVoz(crudas, []);
  expect(sinVoz).toHaveLength(crudas.length); sinVoz.forEach((w, i) => { expect(w.hasta).toBeGreaterThan(w.desde); if (i) expect(w.desde).toBeGreaterThanOrEqual(sinVoz[i - 1].desde); });
});

test('ajustarAVoz y frasesCortas con casos pequeños: palabras que caen en un silencio, amontonadas, y el margen', () => {
  const p = (texto, desde, hasta) => ({ texto, desde, hasta });
  // «dos» cae en un silencio justo antes de la voz: pasa a empezar con ella; «uno» acaba donde acaba la voz
  const a = W.ajustarAVoz([p('uno', 1.0, 1.4), p('dos', 2.7, 3.0), p('tres', 3.2, 3.4)], [[0.9, 1.5], [2.9, 3.6]]);
  expect(a.map(w => [w.desde, w.hasta])).toEqual([[0.9, 1.5], [2.9, 3.2], [3.2, 3.6]]); // la primera palabra de cada tramo empieza con la voz
  // tres palabras pegadas por el DTW en el mismo instante se reparten por su largo dentro del tramo
  const b = W.ajustarAVoz([p('a', 1, 1), p('casa', 1, 1), p('grande', 1, 1)], [[1, 2]]);
  expect(b[0].desde).toBe(1); b.forEach((w, i) => { expect(w.hasta - w.desde).toBeGreaterThanOrEqual(.04 - 1e-9); if (i) expect(w.desde).toBeGreaterThanOrEqual(b[i - 1].hasta - 1e-9); });
  expect(b[2].hasta).toBe(2); expect(b[1].hasta - b[1].desde).toBeLessThan(b[2].hasta - b[2].desde + .5);
  // frases: una pausa de 0,3 s o más corta SIEMPRE (aunque sea una palabra suelta) y entre ellas no hay subtítulo; sin pausa, enlazan
  const f = W.frasesCortas([p('Hola', 0, .4), p('a', .4, .5), p('todos', .5, 1), p('Bien', 1.4, 1.8), p('hecho', 1.85, 2.2)]);
  expect(f.map(x => x.texto)).toEqual(['Hola a todos', 'Bien hecho']);
  expect(f[0].hasta).toBe(1.1); expect(f[1].hasta).toBe(2.3); // fin de la última palabra + 0,1 s
  const g = W.frasesCortas([p('Uno', 0, .5), p('dos', .55, 1)]);
  expect(g).toHaveLength(1);
  const solas = W.frasesCortas([p('Uno', 0, .5), p('dos', 1, 1.4), p('tres', 2, 2.5)]);
  expect(solas.map(x => x.texto)).toEqual(['Uno', 'dos', 'tres']); // tres pausas de 0,5 s: tres frases, sin silencios cubiertos
  expect(solas.every((x, i) => !solas[i + 1] || x.hasta < solas[i + 1].desde)).toBe(true);
  // el margen nunca pasa de 0,15 s aunque se pida más
  expect(W.frasesCortas([p('Uno', 0, 1)], { margen: 2 })[0].hasta).toBe(1.15);
});

test('la caché de transcripciones lleva la versión de los tiempos y la app baja el detector de voz con su huella', () => {
  expect(W.VERSION).toBeGreaterThanOrEqual(3);
  const programas = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'app', 'servidor', 'programas.mjs'), 'utf8');
  for (const x of ['huggingface.co/ggml-org/whisper-vad', 'ggml-silero-v5.1.2.bin', 'bytes: 885098', '29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf']) expect(programas).toContain(x);
  const conector = fs.readFileSync(path.join(__dirname, '..', 'conector', 'server', 'index.js'), 'utf8');
  // desde la fase I la clave se calcula en servidor/transcripciones.cjs (con la versión) y el conector solo le pasa lib.VERSION
  const cache = fs.readFileSync(path.join(__dirname, '..', 'servidor', 'transcripciones.cjs'), 'utf8');
  expect(cache).toContain("'v' + (version || 1)"); expect(conector).toContain('version = lib.VERSION || 1');
});

/* ------------------------------------------------------------------ la capa en el navegador */
const CUES = [
  { desde: 0.5, hasta: 1.5, texto: 'Hola a todos', palabras: [{ texto: 'Hola', desde: 0.5, hasta: 0.8 }, { texto: 'a', desde: 0.8, hasta: 0.9 }, { texto: 'todos', desde: 0.9, hasta: 1.5 }] },
  { desde: 3, hasta: 4, texto: 'Hoy toca pierna', palabras: [{ texto: 'Hoy', desde: 3, hasta: 3.3 }, { texto: 'toca', desde: 3.3, hasta: 3.6 }, { texto: 'pierna', desde: 3.6, hasta: 4 }] },
];

test('normalizeScene: la capa subtitulos conserva las frases, las ordena, no las deja pisarse y se estila como un texto', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async cues => {
    const { normalizeScene } = await import('/src/model/scene.js');
    const sucia = [
      { desde: 3, hasta: 4, texto: '  Hoy   toca  pierna ', palabras: [{ texto: 'Hoy', desde: 3, hasta: 3.3 }, { texto: 'toca', desde: 3.3, hasta: 3.6 }, { texto: 'pierna', desde: 3.6, hasta: 9 }] },
      { desde: 0.5, hasta: 3.4, texto: 'Hola a todos' }, // pisa a la siguiente y no trae palabras
      { desde: 'x', hasta: 2, texto: 'sin tiempo' }, { desde: 1, hasta: 2, texto: '' }, null, 'basura',
    ];
    const s = normalizeScene({ dur: 6, layers: [{ type: 'subtitulos', cues: sucia, size: 70, hlStyle: 'box', wrapW: 900 }, { type: 'subtitulos', frases: cues, voz: [[0.4, 1.6], [2.9, 4.1], ['a', 2]] }] }, 'motion');
    const v = normalizeScene({ aspect: '9:16', layers: [{ type: 'subtitulos', cues }] }, 'motion');
    const miniatura = normalizeScene({ layers: [{ type: 'subtitulos', cues }] }, 'thumb');
    const vacia = normalizeScene({ dur: 3, layers: [{ type: 'subtitulos' }] }, 'motion');
    // editar_animacion: se cambian las frases y el estilo de la capa por su nombre, sin tocar lo demás
    const { applyEdits } = await import('/src/model/scene.js');
    const doc = normalizeScene({ dur: 6, layers: [{ type: 'subtitulos', name: 'Subs', cues, size: 64 }] }, 'motion');
    const e = applyEdits(doc, { capas: [{ capa: 'Subs', hlStyle: 'none', cues: [{ desde: 1, hasta: 2, texto: 'Nueva frase' }] }] }, 'motion');
    const editada = { cues: e.doc.layers[0].cues.map(c => [c.texto, c.desde, c.hasta, c.palabras.length]), hlStyle: e.doc.layers[0].hlStyle, size: e.doc.layers[0].size, avisos: e.avisos };
    return { editada, L: s.layers[0], M: s.layers[1], vertical: v.layers[0], miniatura: miniatura.layers.length, vacia: vacia.layers[0].cues, dur: s.dur };
  }, CUES);
  const L = r.L;
  expect(L.type).toBe('subtitulos'); expect(L.cues.map(c => [c.desde, c.hasta, c.texto])).toEqual([[0.5, 3, 'Hola a todos'], [3, 4, 'Hoy toca pierna']]); // ordenadas, sin pisarse, texto limpio
  expect(L.cues[0].palabras.map(w => w.texto)).toEqual(['Hola', 'a', 'todos']); // sin palabras, se reparten
  expect(L.cues[0].palabras[0].desde).toBe(0.5); expect(L.cues[0].palabras[2].hasta).toBeCloseTo(3, 2);
  expect(L.cues[1].palabras[2].hasta).toBe(4); // la palabra que se salía de la frase se recorta
  expect(L).toMatchObject({ size: 70, hlStyle: 'box', wrapW: 900, font: 'Bricolage Grotesque', weight: 700, fill: '#FFFFFF', stroke: '#000000', upper: false, inAnim: 'none', outAnim: 'none', start: 0 }); // G.3: sin estilo propio, el de la marca
  expect(L.x).toBe(960); expect(L.y).toBe(962); expect(L.hlColor).toBe('#E62117'); // caja: rojo del canal
  // alias «frases» y tramos con voz válidos
  expect(r.M.cues).toHaveLength(2); expect(r.M.voz).toEqual([[0.4, 1.6], [2.9, 4.1]]); expect(r.M.hlStyle).toBe('color'); expect(r.M.hlColor).toBe('#6FE7F2');
  // vertical: más arriba y con letra proporcionada
  expect(r.vertical.x).toBe(540); expect(r.vertical.y).toBe(1306); expect(r.vertical.wrapW).toBe(972);
  expect(r.miniatura).toBe(0); expect(r.vacia).toEqual([]);
  expect(r.editada).toEqual({ cues: [['Nueva frase', 1, 2, 2]], hlStyle: 'none', size: 64, avisos: [] });
  expect(r.dur).toBe(6);
});

/* dibuja la escena en un lienzo y cuenta píxeles visibles / amarillos en la franja de los subtítulos */
const PIXELES = async (page, doc, t) => page.evaluate(async ({ doc, t }) => {
  const { renderScene } = await import('/src/engine/render-scene.js');
  const { normalizeScene } = await import('/src/model/scene.js');
  const n = normalizeScene(doc, 'motion');
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d');
  renderScene(c, n, { motion: true, DW: 1920, DH: 1080, t, transparent: true });
  const d = c.getImageData(0, 700, 1920, 380).data; let vis = 0, amar = 0, ax = 0, minX = 1920, maxX = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 40) { vis++; const x = (i / 4) % 1920; minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
    if (d[i + 3] > 200 && d[i] > 200 && d[i + 1] > 170 && d[i + 2] < 90) { amar++; ax += (i / 4) % 1920; }
  }
  return { vis, amar, cx: amar ? ax / amar : 0, minX, maxX };
}, { doc, t });

test('se dibuja SOLO la frase activa, nada en los silencios, y la palabra que suena en amarillo', async ({ page }) => {
  await abrirApp(page, 'motion');
  const doc = { dur: 6, bg: 'transparente', layers: [{ type: 'subtitulos', cues: CUES, size: 80, font: 'Montserrat', upper: true, strokeW: 8, hlColor: '#FFD400' }] }; // con el estilo de antes (amarillo): lo que se prueba es qué se dibuja y cuándo
  await page.evaluate(() => document.fonts.ready);
  const silencio1 = await PIXELES(page, doc, 0.2), hola = await PIXELES(page, doc, 0.6), todos = await PIXELES(page, doc, 1.2), entre = await PIXELES(page, doc, 2.2), hoy = await PIXELES(page, doc, 3.1), despues = await PIXELES(page, doc, 5);
  expect(silencio1.vis).toBe(0); expect(entre.vis).toBe(0); expect(despues.vis).toBe(0); // antes, entre y después de las frases: nada
  expect(hola.vis).toBeGreaterThan(2000); expect(hoy.vis).toBeGreaterThan(2000);
  // la palabra resaltada avanza de izquierda a derecha dentro de la frase
  expect(hola.amar).toBeGreaterThan(100); expect(todos.amar).toBeGreaterThan(100);
  expect(todos.cx).toBeGreaterThan(hola.cx + 100);
  // a la mitad de la frase «a» (corta) está encendida otra palabra: el amarillo se mueve entre palabras
  const a = await PIXELES(page, doc, 0.85); expect(a.cx).toBeGreaterThan(hola.cx); expect(a.cx).toBeLessThan(todos.cx);
  // frase distinta = texto distinto (otra anchura)
  expect(hoy.maxX - hoy.minX).not.toBe(hola.maxX - hola.minX);
  // sin resaltar: nada amarillo
  const sin = await PIXELES(page, { ...doc, layers: [{ ...doc.layers[0], hlStyle: 'none' }] }, 1.2);
  expect(sin.amar).toBe(0); expect(sin.vis).toBeGreaterThan(2000);
  // con ancho máximo pequeño la frase pasa a dos líneas y es más estrecha
  const dos = await PIXELES(page, { ...doc, layers: [{ ...doc.layers[0], wrapW: 300 }] }, 1.2);
  expect(dos.maxX - dos.minX).toBeLessThan(todos.maxX - todos.minX);
});

test('la capa se mueve, escala y estila como un texto: recuadro de selección, escala y estilo rápido', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const r = await page.evaluate(async cues => {
    const ed = window.__CS.MODS.motion;
    const { layerSize, hitLayer, scaleLayer, layerLabel } = await import('/src/engine/layers.js');
    const L = ed.addSmart('subtitulos'); ed.refresh(true);
    L.cues = cues; ed.refresh(true);
    const a = layerSize(L), size0 = L.size, w0 = L.wrapW;
    scaleLayer(L, 2);
    const b = layerSize(L);
    return { tipo: L.type, a, b, size0, size1: L.size, wrap: [w0, L.wrapW], hit: hitLayer(L, L.x, L.y), fuera: hitLayer(L, 5, 5), etiqueta: layerLabel(L), n: ed.doc.layers.filter(l => l.type === 'subtitulos').length, sel: ed.sel === L.id };
  }, CUES);
  expect(r.tipo).toBe('subtitulos'); expect(r.n).toBe(1); expect(r.sel).toBe(true);
  expect(r.a.w).toBeGreaterThan(100); expect(r.b.w).toBeGreaterThan(r.a.w * 1.5); expect(r.size1).toBeCloseTo(r.size0 * 2, 3); expect(r.wrap[1]).toBeCloseTo(r.wrap[0] * 2, 3);
  expect(r.hit).toBe(true); expect(r.fuera).toBe(false); expect(r.etiqueta).toBe('Subtítulos');
});

test('el inspector lista las frases (editables) y la línea de tiempo las dibuja como marcas dentro de la barra de la única capa', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await page.evaluate(async cues => {
    const ed = window.__CS.MODS.motion;
    const L = ed.addSmart('subtitulos'); L.cues = cues; L.start = 0; L.end = 5; L.voz = [[0.45, 1.55], [2.95, 4.05]]; ed.commit(); ed.refresh(true);
  }, CUES);
  // línea de tiempo: una sola barra con dos marcas
  await expect(page.locator('.tlbar .tlcue')).toHaveCount(2);
  expect(await page.locator('.tlbar.t-subtitulos').count()).toBe(1); // una sola barra para todas las frases
  const marcas = await page.locator('.tlbar .tlcue').evaluateAll(els => els.map(e => [e.style.left, e.title]));
  expect(marcas[0][0]).toBe('10%'); expect(marcas[0][1]).toContain('Hola a todos'); expect(marcas[1][0]).toBe('60%');
  // inspector: la lista de frases con su texto, desde y hasta
  await expect(page.getByText('Frases (2)')).toBeVisible();
  const campos = page.locator('[id$="c0-t"]'); await expect(campos).toHaveValue('Hola a todos');
  await expect(page.locator('[id$="c1-t"]')).toHaveValue('Hoy toca pierna');
  // cambiar el texto de una frase reparte sus palabras; cambiar el «hasta» las estira
  await campos.fill('Buenas a todos amigos'); await campos.dispatchEvent('change');
  const c0 = await page.evaluate(() => { const c = window.__CS.MODS.motion.doc.layers.find(l => l.type === 'subtitulos').cues[0]; return { texto: c.texto, palabras: c.palabras.map(w => w.texto), ini: c.palabras[0].desde, fin: c.palabras[c.palabras.length - 1].hasta }; });
  expect(c0.palabras).toEqual(['Buenas', 'a', 'todos', 'amigos']); expect(c0.ini).toBeCloseTo(0.5, 2); expect(c0.fin).toBeCloseTo(1.5, 2);
  const h = page.locator('[id$="c0-h"]'); await h.fill('2'); await h.dispatchEvent('change');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.find(l => l.type === 'subtitulos').cues[0].palabras.at(-1).hasta)).toBeCloseTo(2, 2);
  // «Ajustar a la voz»: la frase 1 acaba donde acaba la voz (1,55 + margen), no en 2
  await page.getByRole('button', { name: 'Ajustar a la voz' }).click();
  const ajustada = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.find(l => l.type === 'subtitulos').cues.map(c => [c.desde, c.hasta]));
  expect(ajustada[0][0]).toBe(0.45); expect(ajustada[0][1]).toBeCloseTo(1.65, 2); expect(ajustada[1]).toEqual([2.95, 4.15]);
  // añadir una frase en el cabezal y eliminar otra
  await page.getByRole('button', { name: 'Añadir frase en el cabezal' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.find(l => l.type === 'subtitulos').cues.length)).toBe(3);
});

test('el menú Insertar y el panel Elementos crean la capa de subtítulos (una sola) y se guarda y recarga con el proyecto', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await page.getByRole('tab', { name: 'Elementos' }).click();
  await page.getByRole('button', { name: 'Subtítulos', exact: true }).click();
  const L = await page.evaluate(() => { const d = window.__CS.MODS.motion.doc; return d.layers.filter(l => l.type === 'subtitulos').map(l => ({ cues: l.cues.length, texto: l.cues[0].texto, name: l.name })); });
  expect(L).toEqual([{ cues: 1, texto: 'Aquí van tus subtítulos', name: 'Subtítulos' }]);
  // pasa por el guardado (JSON) sin perder nada
  const vuelta = await page.evaluate(async () => {
    const { normalizeScene } = await import('/src/model/scene.js');
    const d = JSON.parse(JSON.stringify(window.__CS.MODS.motion.doc));
    return normalizeScene(d, 'motion').layers.filter(l => l.type === 'subtitulos').map(l => l.cues[0].palabras.length);
  });
  expect(vuelta).toEqual([4]);
});

/* ------------------------------------------------------------------ el conector */
const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
test.describe('conector', () => {
  let dir;
  test.beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-h3-'));
    fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
    process.env.BEAGU_STUDIO_DIR = dir; process.env.BEAGU_MOTOR_FALSO = path.join(__dirname, 'fixtures', 'motor-falso.cjs');
  });
  test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; delete process.env.BEAGU_MOTOR_FALSO; fs.rmSync(dir, { recursive: true, force: true }); });
  const C = () => require(SERVER);

  test('crear_animacion y editar_animacion aceptan la capa subtitulos, la validan y la guía la documenta', () => {
    const c = C();
    const guia = c.callTool('guia_beagu_studio', { seccion: 'capas' });
    expect(guia).toContain('SUBTITULOS'); expect(guia).toContain('"cues"'); expect(guia).toContain('NADA durante los silencios');
    expect(c.callTool('guia_beagu_studio', { seccion: 'transcripcion' })).toContain('UNA sola capa');
    const r = c.callTool('crear_animacion', { nombre: 'Subs', escena: { dur: 6, bg: 'transparente', layers: [{ type: 'subtitulos', cues: CUES, hlStyle: 'box', size: 64 }] } });
    expect(r).toContain('Hecho'); expect(r).not.toContain('se ignora');
    const idx = JSON.parse(fs.readFileSync(path.join(dir, 'app', 'inbox', 'index.json'), 'utf8'));
    const guardada = JSON.parse(fs.readFileSync(path.join(dir, 'app', 'inbox', idx.items[0].file), 'utf8'));
    expect(JSON.stringify(guardada)).toContain('Hoy toca pierna');
    // errores claros: sin cues, cue sin tiempos, en una miniatura
    expect(() => c.callTool('crear_animacion', { nombre: 'X', escena: { layers: [{ type: 'subtitulos' }] } })).toThrow('necesitan «cues»');
    expect(() => c.callTool('crear_animacion', { nombre: 'X', escena: { layers: [{ type: 'subtitulos', cues: [{ texto: 'hola' }] }] } })).toThrow('cues[0] necesita');
    expect(() => c.callTool('crear_miniatura', { nombre: 'X', escena: { layers: [{ type: 'subtitulos', cues: CUES }] } })).toThrow('solo existe en animaciones');
    // un campo que no existe en la capa se avisa
    expect(c.callTool('crear_animacion', { nombre: 'Y', escena: { layers: [{ type: 'subtitulos', cues: CUES, texto: 'no existe' }] } })).toContain('«texto» no existe');
  });

  test('transcribir_medio: una transcripción guardada con la versión anterior de los tiempos no se devuelve (se vuelve a hacer) y la nueva lleva su versión', async () => {
    const c = C(), videos = path.join(dir, 'videos'); fs.mkdirSync(videos);
    const f = path.join(videos, 'final.mp4'); fs.writeFileSync(f, 'x');
    // la H.2 guardaba con esta clave (sin versión): ahí queda una transcripción mala de las de antes
    const st = fs.statSync(f), claveVieja = require('node:crypto').createHash('sha1').update([f, st.size, Math.round(st.mtimeMs), 0, 0, 'es', 'large-v3'].join('|')).digest('hex').slice(0, 10);
    const salida = path.join(dir, 'app', 'medios', 'transcripciones'); fs.mkdirSync(salida, { recursive: true });
    fs.writeFileSync(path.join(salida, `final-${claveVieja}.json`), JSON.stringify({ idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', segundosDeProceso: 1, duracion: 5, frases: [{ desde: 30.63, hasta: 46.48, texto: 'frase mala de antes', palabras: [] }] }));
    const a = await c.callTool('transcribir_medio', { ruta: f });
    expect(a).not.toContain('frase mala de antes'); expect(a).not.toContain('guardada de antes'); expect(a).toContain('Hola a todos');
    const json = path.join(salida, fs.readdirSync(salida).find(n => n.endsWith('.json') && !n.includes(claveVieja)));
    expect(JSON.parse(fs.readFileSync(json, 'utf8')).version).toBe(W.VERSION);
    expect(await c.callTool('transcribir_medio', { ruta: f })).toContain('guardada de antes');
  });
});
