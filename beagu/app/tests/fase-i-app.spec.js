// Fase I (app): la transcripción como recurso del panel «Medios» y «Subtitular pista». El servidor de Node está simulado con page.route
// (sin Whisper, sin ffmpeg): la prueba de que el servidor guarda y reutiliza está en fase-i-servidor.spec.js.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, hacerMp4, json, nuevaAnimacion, simularServidor } = require('./servidor-simulado');

const CON_WHISPER = { ...ESTADO, whisper: { listo: true, modelo: 'large-v3', gpu: 'cpu' } };
const P = (texto, desde, hasta) => ({ texto, desde, hasta });
const FRASES = [
  { desde: 0.2, hasta: 0.9, texto: 'Hola a todos', palabras: [P('Hola', 0.2, 0.4), P('a', 0.4, 0.5), P('todos', 0.5, 0.9)] },
  { desde: 1.0, hasta: 1.9, texto: 'Hoy toca pierna.', palabras: [P('Hoy', 1.0, 1.2), P('toca', 1.25, 1.5), P('pierna.', 1.55, 1.9)] },
];
const CLAVE = 'abcdef0123', ARCHIVO = `medios/transcripciones/toma-${CLAVE}.json`;
const RECURSO = { clave: CLAVE, archivo: ARCHIVO, desde: 0, dur: 2, hasta: 2, idioma: 'es', modelo: 'large-v3', frases: 2, palabras: 6 };
const RESULTADO = (cache = false) => ({ idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', segundosDeProceso: 12, duracion: 2, desde: 0, frases: FRASES, segmentos: FRASES, cache, recurso: RECURSO });
const cue = (texto, desde, hasta, ref, auto) => { const ws = texto.split(' '), d = (hasta - desde) / ws.length; return { desde, hasta, texto, ref, auto: auto || texto, palabras: ws.map((w, i) => P(w, +(desde + i * d).toFixed(3), +(desde + (i + 1) * d).toFixed(3))) }; };

/* el servidor simulado + Whisper + las transcripciones guardadas + «subtitular» */
async function simular(page) {
  const sim = await simularServidor(page, { estado: CON_WHISPER });
  Object.assign(sim, { pedidos: [], subPedidos: [], borrados: [], subCues: [], cache: false, disco: true, subResultado: null });
  await page.route(/\/api\/transcribir$/, r => { const b = JSON.parse(r.request().postData()); sim.pedidos.push(b); return json(r, { trabajo: 'cccccccccccc' }, 202); });
  await page.route(/\/api\/trabajos\/cccccccccccc$/, r => json(r, { id: 'c', estado: 'listo', progreso: 1, resultado: RESULTADO(sim.cache && !sim.pedidos[sim.pedidos.length - 1].forzar) }));
  await page.route(/\/api\/subtitular$/, r => { sim.subPedidos.push(JSON.parse(r.request().postData())); return json(r, { trabajo: 'dddddddddddd' }, 202); });
  await page.route(/\/api\/trabajos\/dddddddddddd$/, r => json(r, { id: 'd', estado: 'listo', progreso: 1, resultado: sim.subResultado || { cues: sim.subCues, recursos: [], nuevas: [], avisos: [], tramos: 1, palabras: 0 } }));
  await page.route(/\/api\/transcripciones\/borrar$/, r => { sim.borrados.push(JSON.parse(r.request().postData()).clave); return json(r, { borrados: 2 }); });
  await page.route(new RegExp(`/${ARCHIVO.replace(/\//g, '\\/')}$`), r => (sim.disco ? json(r, { archivo: 'x', frases: FRASES, voz: [] }) : r.fulfill({ status: 404, body: '' })));
  return sim;
}
async function conVideo(page, b64) {
  return page.evaluate(async b64 => {
    const ed = window.__CS.MODS.motion, bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    ed.T.t = 1; const L = await ed.addFile(new File([u], 'toma.mp4', { type: 'video/mp4' }), null); ed.T.t = 1; return { id: L.id, src: L.src };
  }, b64);
}
const estado = page => page.evaluate(() => { const d = window.__CS.MODS.motion.doc; return { trans: d.transcripciones || [], subs: d.layers.filter(L => L.type === 'subtitulos').map(L => ({ id: L.id, name: L.name, start: L.start, end: L.end, fuente: L.fuente, size: L.size, fill: L.fill, cues: L.cues.map(c => [c.texto, c.desde, c.hasta, c.ref, c.auto]) })) }; });
async function preparar(page) {
  const sim = await simular(page);
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page);
  const v = await conVideo(page, b64);
  await page.getByRole('tab', { name: 'Medios' }).click();
  return { sim, ...v };
}

test('Transcribir deja la transcripción como recurso colgado de su medio (icono, tramo, palabras); borrar la capa no la borra', async ({ page }) => {
  const { sim } = await preparar(page);
  await page.locator('.mediapool .media .mtrans').click();
  await expect(page.locator('.mediapool .mtr')).toHaveCount(1, { timeout: 15000 });
  await expect(page.locator('.mediapool .mtr')).toContainText('0:00–0:02'); await expect(page.locator('.mediapool .mtr')).toContainText('6 palabras');
  // cuelga de su medio: va justo detrás de su tarjeta
  expect(await page.evaluate(() => document.querySelector('.medialist .media + .mtr') !== null)).toBe(true);
  let e = await estado(page);
  expect(e.trans).toEqual([{ id: CLAVE, medio: expect.any(String), archivo: ARCHIVO, desde: 0, dur: 2, palabras: 6, frases: 2, idioma: 'es' }]);
  expect(e.subs).toHaveLength(1);
  // borrar la capa de subtítulos no borra el recurso
  await page.evaluate(id => { const ed = window.__CS.MODS.motion; ed.doc.layers = ed.doc.layers.filter(L => L.id !== id); ed.commit(); ed.refresh(true); }, e.subs[0].id);
  e = await estado(page); expect(e.subs).toHaveLength(0); expect(e.trans).toHaveLength(1);
  await expect(page.locator('.mediapool .mtr')).toHaveCount(1);
  expect(sim.pedidos).toHaveLength(1);
  // el recurso va en lo que se guarda del proyecto
  expect(await page.evaluate(() => JSON.parse(window.__CS.MODS.motion.serialize()).transcripciones.length)).toBe(1);
});

test('arrastrar la transcripción a la línea de tiempo (o «Añadir a la línea de tiempo») crea la capa sin volver a transcribir', async ({ page }) => {
  const { sim } = await preparar(page);
  await page.locator('.mediapool .media .mtrans').click();
  await expect(page.locator('.mediapool .mtr')).toHaveCount(1, { timeout: 15000 });
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.doc.dur = 20; ed.doc.layers = ed.doc.layers.filter(L => L.type !== 'subtitulos'); ed.commit(); ed.refresh(true); });
  // soltarla en la línea de tiempo, hacia la mitad
  await page.evaluate(() => {
    const tr = document.querySelector('.tltracks'), r = tr.getBoundingClientRect(), dt = new DataTransfer();
    dt.setData('text/x-trans', window.__CS.MODS.motion.doc.transcripciones[0].id);
    tr.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: r.left + r.width * .5, clientY: r.top + 4, bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => (await estado(page)).subs.length).toBe(1);
  let e = await estado(page);
  expect(e.subs[0].start).toBeGreaterThan(0.5); // empieza donde se soltó (hacia la mitad de la animación)
  expect(e.subs[0].cues.map(c => c[0])).toEqual(['Hola a', 'todos', 'Hoy toca', 'pierna']); // G.3: en grupos de 2 palabras
  await expect(page.locator('#toast')).toContainText('transcripción guardada');
  // y con el botón, en el cabezal
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 0; });
  await page.getByRole('button', { name: /Añadir a la línea de tiempo la transcripción de/ }).click();
  await expect.poll(async () => (await estado(page)).subs.length).toBe(2);
  e = await estado(page); expect(e.subs[1].start).toBe(0);
  expect(sim.pedidos).toHaveLength(1); // nunca se ha vuelto a transcribir
});

test('«Transcribir» sobre algo ya transcrito reutiliza la guardada (sin duplicar el recurso); «Volver a transcribir» la rehace sin poner subtítulos', async ({ page }) => {
  const { sim } = await preparar(page);
  await page.locator('.mediapool .media .mtrans').click();
  await expect(page.locator('.mediapool .mtr')).toHaveCount(1, { timeout: 15000 });
  await expect(page.locator('.transc')).toHaveCount(0);
  sim.cache = true; // el servidor ya la tenía
  await page.locator('.mediapool .media .mtrans').click();
  await expect(page.locator('#toast')).toContainText('transcripción guardada', { timeout: 15000 });
  expect((await estado(page)).trans).toHaveLength(1); // el mismo recurso
  expect((await estado(page)).subs).toHaveLength(2);
  // volver a transcribir: pide al servidor que la haga otra vez y no pone otra capa
  await page.getByRole('button', { name: /Volver a transcribir toma\.mp4/ }).click();
  await expect(page.locator('#toast')).toContainText('Transcripción rehecha', { timeout: 15000 });
  expect(sim.pedidos[sim.pedidos.length - 1]).toMatchObject({ forzar: true, desde: 0 });
  expect((await estado(page)).subs).toHaveLength(2);
});

test('quitar el recurso pide confirmación, borra el archivo guardado y no toca las capas ya creadas', async ({ page }) => {
  const { sim } = await preparar(page);
  await page.locator('.mediapool .media .mtrans').click();
  await expect(page.locator('.mediapool .mtr')).toHaveCount(1, { timeout: 15000 });
  await page.getByRole('button', { name: /Quitar la transcripción de/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Quitar la transcripción');
  expect(sim.borrados).toEqual([]); expect((await estado(page)).trans).toHaveLength(1); // sin confirmar no pasa nada
  await page.getByRole('dialog').getByRole('button', { name: 'Quitar la transcripción' }).click();
  await expect(page.locator('.mediapool .mtr')).toHaveCount(0);
  expect(sim.borrados).toEqual([CLAVE]);
  const e = await estado(page); expect(e.trans).toHaveLength(0); expect(e.subs).toHaveLength(1);
});

test('si la transcripción guardada ya no está en la carpeta, avisa en vez de fallar', async ({ page }) => {
  const { sim } = await preparar(page);
  await page.locator('.mediapool .media .mtrans').click();
  await expect(page.locator('.mediapool .mtr')).toHaveCount(1, { timeout: 15000 });
  sim.disco = false;
  await page.getByRole('button', { name: /Añadir a la línea de tiempo la transcripción de/ }).click();
  await expect(page.locator('#toast')).toContainText('ya no está en la carpeta de medios');
  expect((await estado(page)).subs).toHaveLength(1);
});

/* tres clips de audio del mismo medio en A1: uno normal, uno movido con from≠0 y uno silenciado */
async function pistaConClips(page, src) {
  return page.evaluate(async src => {
    const ed = window.__CS.MODS.motion, d = ed.doc, T = await import('/src/model/tracks.js');
    d.dur = 10;
    const mk = (start, end, from, extra = {}) => { const L = ed.baseLayer(window.__CS.editorDefaults.audio(src, 'toma.mp4')); Object.assign(L, { start, end, from }, extra); T.placeLayer(d, L); return L; };
    const a = mk(0, 1, 0), b = mk(3, 4, 1), c = mk(5, 6, 0, { muted: true });
    ed.commit(); ed.refresh(true);
    return { track: a.track, ids: [a.id, b.id, c.id], pista: d.tracks.find(t => t.id === a.track).name, mismo: a.track === b.track && b.track === c.track };
  }, src);
}

test('«Subtitular pista» (clic derecho en la cabecera): manda los clips de la pista salvo los silenciados y crea UNA capa con fuente.pista', async ({ page }) => {
  const { sim, src } = await preparar(page);
  const p = await pistaConClips(page, src);
  expect(p.mismo).toBe(true);
  sim.subCues = [cue('Hola a todos', 0.2, 0.9, `medios/${src}.mp4:20`), cue('Hoy toca pierna', 3.1, 3.9, `medios/${src}.mp4:100`)];
  sim.subResultado = { cues: sim.subCues, recursos: [{ ...RECURSO, medio: `medios/${src}.mp4`, nueva: true }], nuevas: [CLAVE], avisos: [], tramos: 2, palabras: 6 };
  await page.locator(`.tlhdr[data-track="${p.track}"]`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Subtitular pista' }).click();
  await expect.poll(async () => (await estado(page)).subs.length, { timeout: 15000 }).toBe(1);
  // al servidor, solo lo que suena, con sus tiempos de línea de tiempo y del medio
  expect(sim.subPedidos).toHaveLength(1);
  expect(sim.subPedidos[0].clips).toEqual([
    { archivo: `medios/${src}.mp4`, from: 0, start: 0, end: 1, speed: 1, dur: expect.any(Number) },
    { archivo: `medios/${src}.mp4`, from: 1, start: 3, end: 4, speed: 1, dur: expect.any(Number) },
  ]);
  const e = await estado(page);
  expect(e.subs[0]).toMatchObject({ name: 'Subtítulos de ' + p.pista, fuente: { pista: p.track, nombre: p.pista }, start: 0.2 });
  expect(e.subs[0].cues.map(c => [c[0], c[1], c[2]])).toEqual([['Hola a', 0, 0.467], ['todos', 0.467, 0.7], ['Hoy toca', 2.9, 3.433], ['pierna', 3.433, 3.7]]); // desde el principio de la capa, en grupos
  expect(e.subs[0].end).toBeCloseTo(0.2 + 3.7 + 0.2, 2);
  expect(e.trans).toHaveLength(1); // la transcripción que hizo falta queda como recurso
  await expect(page.locator('#toast')).toContainText('Subtítulos de');
  // la capa va en una pista de vídeo (no en la de audio)
  expect(await page.evaluate(() => { const d = window.__CS.MODS.motion.doc, L = d.layers.find(l => l.type === 'subtitulos'); return d.tracks.find(t => t.id === L.track).kind; })).toBe('video');
});

test('«Actualizar subtítulos» recalcula tras mover un clip, conserva el estilo y las frases corregidas a mano que no han cambiado', async ({ page }) => {
  const { sim, src } = await preparar(page);
  const p = await pistaConClips(page, src), ref1 = `medios/${src}.mp4:20`, ref2 = `medios/${src}.mp4:100`;
  sim.subCues = [cue('Hola Pepe', 0.2, 0.9, ref1), cue('Hoy toca', 3.1, 3.9, ref2)]; // una frase = un grupo (2 palabras, menos de 10 letras)
  await page.locator(`.tlhdr[data-track="${p.track}"]`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Subtitular pista' }).click();
  await expect.poll(async () => (await estado(page)).subs.length, { timeout: 15000 }).toBe(1);
  // el usuario cambia el estilo y corrige la primera frase a mano (texto distinto del automático)
  await page.evaluate(() => { const L = window.__CS.MODS.motion.doc.layers.find(l => l.type === 'subtitulos'); L.size = 99; L.fill = '#00FF00'; L.cues[0].texto = 'Hola Pepa'; L.cues[0].palabras = L.cues[0].palabras.map((w, i) => ({ ...w, texto: ['Hola', 'Pepa'][i] })); const ed = window.__CS.MODS.motion; ed.setSelection([L.id]); ed.commit(); ed.refresh(true); });
  const antes = await estado(page);
  // se mueve el segundo clip dos segundos: las frases se recalculan (el servidor ahora devuelve otros tiempos)
  sim.subCues = [cue('Hola Pepe', 0.2, 0.9, ref1), cue('Hoy toca', 5.1, 5.9, ref2)];
  await page.getByRole('button', { name: 'Actualizar subtítulos' }).click();
  await expect.poll(async () => (await estado(page)).subs[0].cues[1][1], { timeout: 15000 }).toBeCloseTo(4.9, 1);
  const e = await estado(page);
  expect(e.subs).toHaveLength(1); expect(e.subs[0].id).toBe(antes.subs[0].id); // la misma capa
  expect(e.subs[0]).toMatchObject({ size: 99, fill: '#00FF00', fuente: { pista: p.track } }); // estilo conservado
  expect(e.subs[0].cues.map(c => c[0])).toEqual(['Hola Pepa', 'Hoy toca']); // la corrección se conserva
  expect(e.subs[0].cues[0][4]).toBe('Hola Pepe'); // y sigue sabiendo cuál era el texto automático
  await expect(page.locator('#toast')).toContainText('1 frase corregida a mano se conserva');
});

test('si la frase automática cambia, la corrección a mano ya no se aplica; en una pista sin clips con sonido avisa', async ({ page }) => {
  const { sim, src } = await preparar(page);
  const p = await pistaConClips(page, src), ref1 = `medios/${src}.mp4:20`;
  sim.subCues = [cue('Hola Pepe', 0.2, 0.9, ref1)];
  await page.locator(`.tlhdr[data-track="${p.track}"]`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Subtitular pista' }).click();
  await expect.poll(async () => (await estado(page)).subs.length, { timeout: 15000 }).toBe(1);
  await page.evaluate(() => { const L = window.__CS.MODS.motion.doc.layers.find(l => l.type === 'subtitulos'); L.cues[0].texto = 'Hola Pepa'; const ed = window.__CS.MODS.motion; ed.setSelection([L.id]); ed.commit(); ed.refresh(true); });
  sim.subCues = [cue('Hola Pepe ya', 0.2, 1.2, ref1)]; // el clip se alargó: la frase automática es otra
  await page.getByRole('button', { name: 'Actualizar subtítulos' }).click();
  await expect.poll(async () => (await estado(page)).subs[0].cues[0][0], { timeout: 15000 }).toBe('Hola Pepe');
  // una pista con todo silenciado
  await page.evaluate(id => { const ed = window.__CS.MODS.motion, d = ed.doc; d.tracks.find(t => t.id === id).muted = true; ed.commit(); ed.refresh(true); }, p.track);
  const n = sim.subPedidos.length;
  await page.locator(`.tlhdr[data-track="${p.track}"]`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /subtítulos de la pista/ }).click();
  await expect(page.locator('#toast')).toContainText('la pista está en silencio');
  expect(sim.subPedidos.length).toBe(n);
});

test('sin el servidor de Node no hay «Subtitular pista» ni transcripciones', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await nuevaAnimacion(page);
  const t = await page.evaluate(async () => { // un clip de audio cualquiera en A1 (la entrada solo sale si hay clips y servidor)
    const ed = window.__CS.MODS.motion, T = await import('/src/model/tracks.js'), L = ed.baseLayer(window.__CS.editorDefaults.audio('x', 'x.mp3')); Object.assign(L, { start: 0, end: 2, from: 0 });
    T.placeLayer(ed.doc, L); ed.commit(); ed.refresh(true); return L.track;
  });
  await page.locator(`.tlhdr[data-track="${t}"]`).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Compactar pistas' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /ubtit/ })).toHaveCount(0);
});

test('normalizeScene conserva las transcripciones (con su medio) y la fuente de los subtítulos, y descarta lo que no vale', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const media = [{ id: 'm1', kind: 'video', name: 'a.mp4', w: 1920, h: 1080, dur: 60, file: 'medios/m1.mp4' }];
    const bien = { id: 'abcdef0123', medio: 'm1', archivo: 'medios/transcripciones/a-abcdef0123.json', desde: 0, dur: 30, palabras: 80, frases: 12, idioma: 'es' };
    const mal = [{ ...bien, id: 'XYZ' }, { ...bien, id: '0123456789', medio: 'otro' }, { ...bien, id: '0123456780', archivo: 'medios/../x.json' }, { ...bien, id: '0123456781', archivo: 'inbox/x.json' }, bien];
    const n = window.__CS.normalizeScene({ dur: 10, media, transcripciones: mal, layers: [{ type: 'subtitulos', fuente: { pista: 'tk1', nombre: 'A1' }, cues: [{ desde: 0, hasta: 1, texto: 'hola', ref: 'm1:5', auto: 'hola' }] }] }, 'motion');
    const sinMedia = window.__CS.normalizeScene({ dur: 10, transcripciones: [bien], layers: [] }, 'motion');
    return { trans: n.transcripciones, fuente: n.layers[0].fuente, cue: n.layers[0].cues[0], sin: sinMedia.transcripciones };
  });
  expect(r.trans).toEqual([{ id: 'abcdef0123', medio: 'm1', archivo: 'medios/transcripciones/a-abcdef0123.json', desde: 0, dur: 30, palabras: 80, frases: 12, idioma: 'es' }]);
  expect(r.fuente).toEqual({ pista: 'tk1', nombre: 'A1' });
  expect(r.cue).toMatchObject({ ref: 'm1:5', auto: 'hola' });
  expect(r.sin).toBeUndefined();
});

test('orden «subtitular» del conector sobre un proyecto guardado: la app subtitula la pista con la misma lógica que el botón', async ({ page }) => {
  const sim = await simular(page);
  await abrirApp(page, 'motion');
  sim.subResultado = { cues: [cue('Hola a todos', 4.2, 4.9, 'medios/m1.mp4:200')], recursos: [{ ...RECURSO, medio: 'medios/m1.mp4', nueva: true }], nuevas: [CLAVE], avisos: [], tramos: 1, palabras: 3 };
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
    const esc = window.__CS.normalizeScene({ dur: 10, media: [{ id: 'm1', kind: 'video', name: 'a.mp4', w: 640, h: 360, dur: 8, file: 'medios/m1.mp4' }],
      layers: [{ type: 'video', src: 'm1', start: 0, end: 3, from: 0, pista: 'V1' }, { type: 'audio', src: 'm1', start: 0, end: 3, from: 2, pista: 'A1' }, { type: 'audio', src: 'm1', start: 4, end: 6, from: 0, pista: 'A1', muted: true }] }, 'motion');
    const { id } = await ed.storeProject(esc, 'Short de prueba');
    const out = await ed.editClaudeProject('Short de prueba', { subtitular: { pista: 'a1', idioma: 'es' } });
    const rec = await DB.get('projects', id), mal = await ed.editClaudeProject('Short de prueba', { subtitular: { pista: 'A9' } });
    return { avisos: out.avisos, malAvisos: mal.avisos, subs: rec.doc.layers.filter(L => L.type === 'subtitulos').map(L => ({ name: L.name, start: L.start, fuente: L.fuente, cues: L.cues.map(c => c.texto) })), trans: rec.doc.transcripciones, a1: rec.doc.tracks.find(t => t.name === 'A1').id };
  });
  expect(sim.subPedidos).toHaveLength(1);
  expect(sim.subPedidos[0]).toMatchObject({ idioma: 'es', clips: [{ archivo: 'medios/m1.mp4', from: 2, start: 0, end: 3, speed: 1 }] }); // el clip silenciado no se manda
  expect(r.subs).toEqual([{ name: 'Subtítulos de A1', start: 4.2, fuente: { pista: r.a1, nombre: 'A1' }, cues: ['Hola a', 'todos'] }]);
  expect(r.trans).toEqual([expect.objectContaining({ id: CLAVE, medio: 'm1', archivo: ARCHIVO, palabras: 6 })]);
  expect(r.avisos.join(' ')).toContain('subtitular: 2 frases (3 palabras) en A1');
  expect(r.malAvisos.join(' ')).toContain('no hay ninguna pista «A9»');
});
