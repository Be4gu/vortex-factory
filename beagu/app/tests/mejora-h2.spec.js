// Mejora H.2: «Transcribir» en la app (Whisper en el servidor de Node, simulado con page.route: no hace falta Whisper ni audio real)
// y los subtítulos con «Palabra resaltada» que salen de la transcripción.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, hacerMp4, json, nuevaAnimacion, simularServidor } = require('./servidor-simulado');

const CON_WHISPER = { ...ESTADO, whisper: { listo: true, modelo: 'large-v3', gpu: 'cpu' } };
const P = (texto, desde, hasta) => ({ texto, desde, hasta });
const FRASES = [
  { desde: 0.2, hasta: 0.9, texto: 'Hola a todos', palabras: [P('Hola', 0.2, 0.4), P('a', 0.4, 0.5), P('todos', 0.5, 0.9)] },
  { desde: 1.0, hasta: 1.9, texto: 'Hoy toca pierna.', palabras: [P('Hoy', 1.0, 1.2), P('toca', 1.25, 1.5), P('pierna.', 1.55, 1.9)] },
];
const MAX_CUES_ESPERADAS = 1500;
const RESULTADO = { idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', segundosDeProceso: 12, duracion: 2, desde: 0, frases: FRASES, segmentos: FRASES };

/* el servidor simulado, más /api/transcribir: `trabajo` decide qué contesta cada vez que la página pregunta por el trabajo */
async function simularWhisper(page, { estado = CON_WHISPER, trabajo = null } = {}) {
  const sim = await simularServidor(page, { estado });
  sim.pedidos = []; sim.cancelaciones = 0; let n = 0;
  await page.route(/\/api\/transcribir$/, r => { sim.pedidos.push(JSON.parse(r.request().postData())); return json(r, { trabajo: 'cccccccccccc' }, 202); });
  await page.route(/\/api\/trabajos\/cccccccccccc\/cancelar$/, r => { sim.cancelaciones++; return json(r, { ok: true }); });
  await page.route(/\/api\/trabajos\/cccccccccccc$/, r => {
    n++;
    if (trabajo) return json(r, trabajo(n, sim));
    return json(r, n < 3 ? { id: 'c', estado: 'en curso', progreso: n * .3, mensaje: 'Transcribiendo con el procesador…' } : { id: 'c', estado: 'listo', progreso: 1, resultado: RESULTADO });
  });
  return sim;
}
/* importa el MP4 de prueba (va a la "carpeta de medios" simulada) y deja el cabezal en t */
async function conVideo(page, b64, t = 1) {
  return page.evaluate(async ({ b64, t }) => {
    const ed = window.__CS.MODS.motion, bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    ed.T.t = t; const L = await ed.addFile(new File([u], 'toma.mp4', { type: 'video/mp4' }), null); ed.T.t = t; return { id: L.id, src: L.src };
  }, { b64, t });
}

test('sin el servidor de Node no hay botón «Transcribir» en ninguna parte', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page);
  const L = await conVideo(page, b64);
  await expect(page.locator('.mediapool .media')).toHaveCount(1);
  await expect(page.locator('.mtrans')).toHaveCount(0);
  await page.evaluate(id => { const ed = window.__CS.MODS.motion; ed.setSelection([id]); ed.refresh(true); }, L.id);
  await expect(page.getByRole('button', { name: 'Transcribir' })).toHaveCount(0);
});

test('Transcribir un medio: progreso sin bloquear, y los subtítulos entran en UNA sola capa con las frases y el tiempo de cada palabra (H.3)', async ({ page }) => {
  const sim = await simularWhisper(page);
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page);
  const { src } = await conVideo(page, b64, 1);
  await page.getByRole('tab', { name: 'Medios' }).click();
  const btn = page.locator('.mediapool .media .mtrans'); await expect(btn).toHaveCount(1);
  await btn.click();
  await expect(page.locator('.transc')).toBeVisible(); await expect(page.locator('.transc')).toContainText('Transcribiendo «toma.mp4»');
  // mientras tanto se puede seguir trabajando (el editor responde)
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.T.t = 2; });
  await expect(page.locator('.transc')).toHaveCount(0, { timeout: 15000 });
  expect(sim.pedidos).toHaveLength(1); expect(sim.pedidos[0]).toMatchObject({ archivo: `medios/${src}.mp4`, desde: 0, idioma: 'es' }); expect(sim.pedidos[0].hasta).toBeCloseTo(2, 0);
  const r = await page.evaluate(() => {
    const d = window.__CS.MODS.motion.doc, subs = d.layers.filter(L => L.type === 'subtitulos');
    return { n: subs.length, textos: d.layers.filter(L => L.type === 'text').length, grupos: d.groups ? Object.keys(d.groups).length : 0, L: subs[0] && { name: subs[0].name, start: subs[0].start, end: subs[0].end, inAnim: subs[0].inAnim, hlStyle: subs[0].hlStyle, cues: subs[0].cues }, video: d.layers.filter(L => L.type === 'video').length };
  });
  // UNA capa de subtítulos (no una por palabra ni una carpeta), junto al vídeo
  expect(r.n).toBe(1); expect(r.textos).toBe(0); expect(r.grupos).toBe(0); expect(r.video).toBe(1);
  expect(r.L).toMatchObject({ name: 'Subtítulos de toma.mp4', start: 1, inAnim: 'rise', hlStyle: 'color' }); // G.3: cada grupo entra con k-rise
  // el cabezal estaba en 1 s: la capa empieza ahí y las frases van desde su principio (0,2 s del archivo = 0,2 s de la capa)
  // G.3: grupos de hasta 2 palabras / 10 letras, cortando en la puntuación (se quita la del final)
  expect(r.L.cues.map(c => [c.desde, c.hasta, c.texto])).toEqual([[0.2, 0.5, 'Hola a'], [0.5, 0.9, 'todos'], [1, 1.55, 'Hoy toca'], [1.55, 1.9, 'pierna']]);
  expect(r.L.cues[0].palabras.map(w => [w.texto, w.desde, w.hasta])).toEqual([['Hola', 0.2, 0.4], ['a', 0.4, 0.5]]);
  expect(r.L.end).toBeCloseTo(3.1, 2); // hasta que acaba la última frase (+ 0,2 s)
  await expect(page.locator('#toast')).toContainText('Subtítulos listos: 4 frases (6 palabras) en una sola capa');
  // deshacer la quita de golpe
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.filter(L => L.type === 'subtitulos').length)).toBe(0);
});

test('Transcribir desde una capa de vídeo usa solo el trozo que se ve y deja los subtítulos en su sitio', async ({ page }) => {
  const sim = await simularWhisper(page);
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page);
  const L = await conVideo(page, b64, 1);
  await page.evaluate(id => { const ed = window.__CS.MODS.motion, l = ed.layer(id); l.from = 1; l.start = 2; l.end = 3; ed.setSelection([id]); ed.refresh(true); }, L.id);
  const btn = page.getByRole('button', { name: 'Transcribir', exact: true }).last();
  await btn.click();
  await expect(page.locator('.transc')).toHaveCount(0, { timeout: 15000 });
  expect(sim.pedidos[0]).toMatchObject({ desde: 1 }); expect(sim.pedidos[0].hasta).toBeCloseTo(2, 0);
  // solo la frase del trozo (1–2 s del archivo); la capa empieza en 2 y enseña el segundo 1 del archivo: sus tiempos van desde 0
  const subs = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.filter(l => l.type === 'subtitulos').map(l => ({ start: l.start, cues: l.cues.map(c => [c.texto, c.desde, c.hasta, c.palabras.map(w => w.desde)]) })));
  expect(subs).toHaveLength(1);
  expect(subs[0].start).toBe(2);
  expect(subs[0].cues).toEqual([['Hoy toca', 0, 0.55, [0, 0.25]], ['pierna', 0.55, 0.9, [0.55]]]);
});

test('sin Whisper instalado el botón explica cómo instalarlo', async ({ page }) => {
  await simularWhisper(page, { estado: { ...ESTADO, whisper: { listo: false, motivo: 'Falta el modelo' } } });
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page); await conVideo(page, b64);
  await page.getByRole('tab', { name: 'Medios' }).click();
  await page.locator('.mediapool .mtrans').click();
  await expect(page.locator('#toast')).toContainText('Programas que usa');
  await expect(page.locator('.transc')).toHaveCount(0);
});

test('cancelar una transcripción en marcha', async ({ page }) => {
  const sim = await simularWhisper(page, { trabajo: (n, s) => (s.cancelaciones ? { id: 'c', estado: 'cancelado', progreso: .2 } : { id: 'c', estado: 'en curso', progreso: .2, mensaje: 'Transcribiendo con el procesador…' }) });
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page); await conVideo(page, b64);
  await page.getByRole('tab', { name: 'Medios' }).click();
  await page.locator('.mediapool .mtrans').click();
  await expect(page.locator('.transc')).toContainText('20 %');
  await expect(page.locator('.mediapool .mtrans')).toBeDisabled(); // una a la vez
  await page.locator('.transc').getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.locator('.transc')).toHaveCount(0, { timeout: 10000 });
  await expect(page.locator('#toast')).toContainText('Transcripción cancelada');
  expect(sim.cancelaciones).toBe(1);
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.filter(l => l.type === 'text').length)).toBe(0);
});

test('subtitleLayer: una capa con las frases del tramo, dentro de la duración, y tamaño y sitio según el formato', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async frases => {
    const { subtitleLayer, MAX_CUES } = await import('/src/model/subtitles.js');
    const a = subtitleLayer(frases, { at: 0, dur: 1.5 });
    const vertical = subtitleLayer(frases, { dur: 6, W: 1080, H: 1920 });
    const horizontal = subtitleLayer(frases, { dur: 6 });
    const muchas = Array.from({ length: MAX_CUES + 50 }, (_, i) => ({ desde: i, hasta: i + .9, palabras: [{ texto: 'palabra', desde: i, hasta: i + .9 }] }));
    const m = subtitleLayer(muchas, { dur: 2000 });
    const trozo = subtitleLayer(frases, { at: 5, from: 1, hasta: 1.3, dur: 20 });
    return { a: a.props.cues.map(c => [c.texto, c.desde, c.hasta]), horizontal: [horizontal.props.x, horizontal.props.y, horizontal.props.size], vertical: [vertical.props.x, vertical.props.y, vertical.props.size], m: [m.frases, m.recortado], trozo: trozo.props.cues.map(c => [c.texto, c.desde, c.hasta]) };
  }, FRASES);
  // la segunda frase empieza a 1,0 s y la animación acaba a 1,5 s: entra, pero su final se recorta a la animación
  expect(r.a).toEqual([['Hola a', 0.2, 0.5], ['todos', 0.5, 0.9], ['Hoy toca', 1, 1.5]]);
  expect(r.horizontal.slice(0, 2)).toEqual([960, 962]); expect(r.horizontal[2]).toBeGreaterThanOrEqual(44); expect(r.horizontal[2]).toBeLessThanOrEqual(84);
  expect(r.vertical.slice(0, 2)).toEqual([540, 1306]); expect(r.vertical[2]).toBeGreaterThan(r.horizontal[2] / 2); // en vertical, más arriba (zona segura)
  expect(r.m[0]).toBe(MAX_CUES_ESPERADAS); expect(r.m[1]).toBe(true);
  expect(r.trozo).toEqual([['Hoy toca', 0, 0.3]]); // solo el tramo pedido (1–1,3 s del archivo), desde el principio de la capa
});
