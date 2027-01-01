// Fase K del plan de auditoría 31-10: no perder trabajo. Una prueba por riesgo (C-1, C-2, C-4, C-5, K.5...).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, hacerMp4, json, nuevaAnimacion, simularServidor } = require('./servidor-simulado');

/* recarga la página y espera a que la app haya abierto el último proyecto de cada módulo */
async function recargar(page) {
  await page.reload();
  await page.evaluate(async () => { const app = await import('/src/app.js'); window.__CS = { MODS: app.MODS }; });
  await page.waitForFunction(() => { const M = window.__CS.MODS; return M.miniaturas && M.miniaturas.pid && M.motion && M.motion.pid; });
  await page.evaluate(() => document.fonts.ready);
}

test('C-1: la foto que solo usa la variante B sobrevive a una recarga', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.miniaturas;
    const { registerCanvas } = await import('/src/services/images.js');
    const { newCanvas } = await import('/src/core/base.js');
    const cv = newCanvas(40, 30), c = cv.getContext('2d'); c.fillStyle = '#e33'; c.fillRect(0, 0, 40, 30);
    registerCanvas(cv, 'foto-solo-de-b');
    ed.doc.layers = [{ id: 'img', type: 'image', src: null, frame: true, x: 400, y: 300, w: 300, fh: 200, hint: 'Foto' }];
    delete ed.doc.variants; delete ed.doc.vi; ed.sel = null; ed.refresh(true);
  });
  const bar = page.locator('#mod-miniaturas .varbar');
  await bar.getByRole('button', { name: 'Variante' }).click();
  await expect(bar.locator('.vartab[aria-pressed="true"]')).toHaveText('B');
  // en B se cambia la foto; luego se vuelve a A (la foto de B queda en doc.variants[1].data)
  await page.evaluate(() => { const ed = window.__CS.MODS.miniaturas; ed.doc.layers[0].src = 'foto-solo-de-b'; ed.commit(); });
  await bar.locator('.vartab', { hasText: 'A' }).click();
  await expect(bar.locator('.vartab[aria-pressed="true"]')).toHaveText('A');
  await page.evaluate(() => window.__CS.MODS.miniaturas.saveNow());
  // la foto ya está en IndexedDB (se guarda sin esperar)
  await page.waitForFunction(async () => { const { DB } = await import('/src/services/db.js'); return !!(await DB.get('images', 'foto-solo-de-b')); });

  await recargar(page);

  const r = await page.evaluate(async () => {
    const { DB, imageIdsOfDoc } = await import('/src/services/db.js'), { IMG } = await import('/src/engine/assets.js');
    const ed = window.__CS.MODS.miniaturas;
    const enDisco = !!(await DB.get('images', 'foto-solo-de-b'));
    const ids = [...imageIdsOfDoc(ed.doc)];
    await ed.switchVariant(1);
    return { enDisco, ids, cargada: IMG.has('foto-solo-de-b'), srcB: ed.doc.layers[0].src };
  });
  expect(r.enDisco).toBe(true);
  expect(r.ids).toContain('foto-solo-de-b');
  expect(r.srcB).toBe('foto-solo-de-b');
  expect(r.cargada).toBe(true);
});

test('C-18: imageIdsOfDoc cuenta capas, originales, fondo, medios, audio y variantes', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const { imageIdsOfDoc } = await import('/src/services/db.js');
    const doc = {
      bgImageId: 'bg', audio: { id: 'aud' }, media: [{ id: 'm-img', kind: 'image' }, { id: 'm-vid', kind: 'video' }],
      layers: [{ type: 'image', src: 'a', cutFrom: 'a-orig' }, { type: 'video', src: 'v' }, { type: 'audio', src: 'au' }, { type: 'text', src: 'no' }],
      variants: [{ name: 'A', data: null }, { name: 'B', data: { layers: [{ type: 'image', src: 'b', cutFrom: 'b-orig' }], media: [{ id: 'm-b', kind: 'image' }] } }],
    };
    return { todo: [...imageIdsOfDoc(doc)].sort(), fotos: [...imageIdsOfDoc(doc, { soloImagenes: true })].sort() };
  });
  expect(r.todo).toEqual(['a', 'a-orig', 'au', 'aud', 'b', 'b-orig', 'bg', 'm-b', 'm-img', 'm-vid', 'v']);
  expect(r.fotos).toEqual(['a', 'a-orig', 'b', 'b-orig', 'bg', 'm-b', 'm-img']);
});

test('C-18: la copia .json lleva las fotos de las variantes inactivas y se importa con ellas', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.miniaturas, exp = await import('/src/services/export.js');
    const { registerCanvas } = await import('/src/services/images.js'), { newCanvas } = await import('/src/core/base.js'), { IMG } = await import('/src/engine/assets.js');
    const foto = (id, color) => { const cv = newCanvas(20, 20), c = cv.getContext('2d'); c.fillStyle = color; c.fillRect(0, 0, 20, 20); registerCanvas(cv, id); };
    foto('json-a', '#33e'); foto('json-b', '#e33'); foto('json-b-orig', '#3e3');
    const capa = (src, cutFrom = null) => ({ id: 'i', type: 'image', src, cutFrom, frame: true, x: 400, y: 300, w: 300, fh: 200, hint: 'Foto' });
    ed.doc.layers = [capa('json-a')]; delete ed.doc.variants; delete ed.doc.vi;
    ed.addVariant(); await new Promise(r => setTimeout(r, 200));
    ed.doc.layers = [capa('json-b', 'json-b-orig')]; ed.commit();
    await ed.switchVariant(0); // la B queda en doc.variants[1].data
    let guardado = null; exp.setDownloads({ async save({ data }) { guardado = data; } });
    await ed.exportProject();
    const j = JSON.parse(guardado);
    // se borran de memoria y se importa la copia
    for (const id of ['json-a', 'json-b', 'json-b-orig']) IMG.delete(id);
    const file = new File([guardado], 'copia.json', { type: 'application/json' });
    await ed.importProject(file);
    return { images: Object.keys(j.images).sort(), cargadas: ['json-a', 'json-b', 'json-b-orig'].map(id => IMG.has(id)) };
  });
  expect(r.images).toEqual(['json-a', 'json-b', 'json-b-orig']);
  expect(r.cargadas).toEqual([true, true, true]);
});

/* ---------- K.2 · la duración no recorta capas al teclear; el campo numérico se corrige ---------- */
async function campoDuracion(page) {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.sel = null; ed.refresh(true); });
  const campo = page.locator('#motion-d-dur');
  await expect(campo).toBeVisible();
  return campo;
}
const finales = page => page.evaluate(() => { const d = window.__CS.MODS.motion.doc; return { dur: d.dur, ends: d.layers.map(L => L.end), starts: d.layers.map(L => L.start) }; });

test('C-2: teclear «30» en Duración no recorta las capas a 3 s', async ({ page }) => {
  const campo = await campoDuracion(page);
  const antes = await finales(page);
  expect(antes.dur).toBe(9);
  await campo.focus(); await campo.press('Control+a');
  await page.keyboard.type('3');
  const medio = await finales(page);
  expect(medio.dur).toBe(3);
  expect(medio.ends).toEqual(antes.ends); // ni una sola capa tocada mientras se teclea
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  const despues = await finales(page);
  expect(despues.dur).toBe(30);
  expect(despues.ends).toEqual(antes.ends);
  expect(despues.starts).toEqual(antes.starts);
  await expect(page.locator('.toast')).not.toContainText('recortado');
});

test('C-2: al confirmar una duración menor sí se recortan las capas, con aviso, y Deshacer las devuelve', async ({ page }) => {
  const campo = await campoDuracion(page);
  const antes = await finales(page);
  await campo.focus(); await campo.press('Control+a');
  await page.keyboard.type('5');
  expect((await finales(page)).ends).toEqual(antes.ends); // aún sin recortar
  await page.keyboard.press('Enter');
  const despues = await finales(page);
  expect(despues.dur).toBe(5);
  expect(despues.ends.every(e => e <= 5)).toBe(true);
  expect(despues.ends.some(e => e === 5)).toBe(true);
  await expect(page.locator('.toast')).toContainText('recortado');
  await page.locator('.toast').getByRole('button', { name: 'Deshacer' }).click();
  expect(await finales(page)).toEqual(antes);
});

test('C-11 y V-18: el campo numérico limpia lo que no es número, corrige el texto, Esc lo restaura y es un spinbutton', async ({ page }) => {
  const campo = await campoDuracion(page);
  await expect(campo).toHaveAttribute('role', 'spinbutton');
  await expect(campo).toHaveAttribute('aria-valuemin', '1');
  await expect(campo).toHaveAttribute('aria-valuemax', '14400');
  await expect(campo).toHaveAttribute('aria-valuenow', '9');
  // letras y espacios se borran al teclearlos
  await campo.focus(); await campo.press('Control+a');
  await page.keyboard.type('1a 2');
  await expect(campo).toHaveValue('12');
  await expect(campo).toHaveAttribute('aria-valuenow', '12');
  // pasarse del máximo: el modelo usa 14400 y, al confirmar, el texto también
  await campo.press('Control+a'); await page.keyboard.type('99999');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBe(14400);
  await page.keyboard.press('Enter');
  await expect(campo).toHaveValue('14400');
  await expect(campo).toHaveAttribute('aria-valuenow', '14400');
  // dejarlo vacío o con letras y salir: vuelve al último valor
  await campo.press('Control+a'); await page.keyboard.type('20'); await page.keyboard.press('Enter');
  await campo.press('Control+a'); await page.keyboard.press('Delete');
  await campo.blur();
  await expect(campo).toHaveValue('20');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBe(20);
  // salir con el texto pasado del máximo también lo corrige
  await campo.focus(); await campo.press('Control+a'); await page.keyboard.type('99999'); await campo.blur();
  await expect(campo).toHaveValue('14400');
  // Esc restaura el valor con el que se entró en el campo
  await campo.focus(); await campo.press('Control+a'); await page.keyboard.type('45');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBe(45);
  await page.keyboard.press('Escape');
  await expect(campo).toHaveValue('14400');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBe(14400);
});

/* ---------- K.3 · guardar antes de cambiar de proyecto o de cerrar; Marcar tiempos; bandeja de Claude ---------- */
test('C-4: un cambio justo antes de abrir otro proyecto (Nuevo, plantilla) se conserva', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.miniaturas, { DB } = await import('/src/services/db.js');
    await ed.saveNow();
    const pid = ed.pid, L = ed.doc.layers.find(l => l.type === 'text');
    L.text = 'CAMBIO URGENTE'; ed.commit(); // el temporizador de 700 ms aún no ha saltado
    await ed.newProject(window.__CS.THUMB_TEMPLATES[0].build(), 'Otro'); // Archivo > Nuevo o una plantilla
    const viejo = await DB.get('projects', pid), nuevo = await DB.get('projects', ed.pid);
    return { distinto: ed.pid !== pid, viejo: JSON.stringify(viejo.doc).includes('CAMBIO URGENTE'), nuevo: JSON.stringify(nuevo.doc).includes('CAMBIO URGENTE'), nombre: nuevo.name };
  });
  expect(r).toEqual({ distinto: true, viejo: true, nuevo: false, nombre: 'Otro' });
});

test('C-4: al abrir otro proyecto desde la lista también se conserva el último cambio', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
    const primero = ed.pid;
    await ed.newProject(ed.blankDoc(), 'Segundo');
    const segundo = ed.pid;
    await ed.openProjectById(primero);
    ed.doc.layers[0].text = 'ULTIMO CAMBIO'; ed.commit();
    await ed.loadRecord(await DB.get('projects', segundo)); // como una tarjeta de «Mis animaciones»
    return JSON.stringify((await DB.get('projects', primero)).doc).includes('ULTIMO CAMBIO');
  });
  expect(r).toBe(true);
});

test('C-4: pagehide guarda lo pendiente y beforeunload avisa solo si hay algo sin guardar', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.miniaturas, { DB } = await import('/src/services/db.js');
    const cierra = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    await ed.flushSave();
    const quieto = cierra();
    const L = ed.doc.layers.find(l => l.type === 'text'); L.text = 'ANTES DE CERRAR'; ed.commit();
    const pendiente = cierra();
    window.dispatchEvent(new Event('pagehide'));
    await ed.flushSave();
    const guardado = JSON.stringify((await DB.get('projects', ed.pid)).doc).includes('ANTES DE CERRAR');
    return { quieto, pendiente, guardado, despues: cierra() };
  });
  expect(r).toEqual({ quieto: false, pendiente: true, guardado: true, despues: false });
});

test('C-5: guardar mientras se marcan tiempos no rompe los tiempos de las capas', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
    const tiempos = () => ed.doc.layers.map(L => [L.start, L.end]);
    const antes = tiempos(), primero = ed.pid;
    ed.setSelection(ed.doc.layers.slice(0, 3).map(L => L.id));
    ed.startMarking();
    const marcando = !!ed.marking, vivoInfinito = ed.doc.layers.slice(0, 3).every(L => L.start === Infinity);
    await ed.saveNow(); ed.rename('Marcando'); await ed.flushSave(); // un guardado cualquiera durante el marcado
    const rec = await DB.get('projects', primero), enDisco = rec.doc.layers.map(L => [L.start, L.end]);
    // y cambiar de proyecto en pleno marcado
    await ed.newProject(ed.blankDoc(), 'Otro');
    const rec2 = await DB.get('projects', primero);
    return { marcando, vivoInfinito, antes, enDisco, tras: rec2.doc.layers.map(L => [L.start, L.end]), sigue: !!ed.marking };
  });
  expect(r.marcando).toBe(true);
  expect(r.vivoInfinito).toBe(true);
  expect(r.enDisco).toEqual(r.antes);
  expect(r.tras).toEqual(r.antes);
  expect(r.sigue).toBe(false);
});

test('C-20: la escena de la bandeja se da por hecha solo si se ha guardado; si falla, avisa y reintenta', async ({ page }) => {
  await abrirApp(page, 'motion', { inbox: true });
  const r = await page.evaluate(async () => {
    const { INBOX, MODS } = await import('/src/app.js');
    clearInterval(INBOX.timer);
    while (INBOX.busy) await new Promise(r => setTimeout(r, 50));
    const hechas = () => JSON.parse(localStorage.getItem('beagu-inbox-done') || '[]');
    localStorage.setItem('beagu-inbox-done', '[]'); INBOX.fallos.clear(); INBOX.avisadas.clear();
    const orig = MODS.motion.storeProject;
    let intentos = 0;
    MODS.motion.storeProject = async () => { intentos++; throw new Error('cuota llena'); };
    await INBOX.poll();
    const trasFallo = hechas().length, aviso = (document.querySelector('.toast') || {}).textContent || '';
    MODS.motion.storeProject = orig;
    await INBOX.poll();
    return { intentos, trasFallo, aviso, luego: hechas().length, proyectos: (await (await import('/src/services/db.js')).DB.all('projects')).filter(p => p.claude).length };
  });
  expect(r.intentos).toBeGreaterThan(0);
  expect(r.trasFallo).toBe(0);
  expect(r.aviso).toContain('No se ha podido guardar la escena');
  expect(r.aviso).toContain('cuota llena');
  expect(r.luego).toBe(r.intentos); // ahora sí: todas guardadas y marcadas
  expect(r.proyectos).toBeGreaterThan(0);
});

/* ---------- K.5 · blindar los cambios de contexto ---------- */
test('C-19: una copia .json rota, de otra versión o de otro módulo no toca el proyecto abierto', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.miniaturas, { DB } = await import('/src/services/db.js');
    await ed.saveNow();
    const doc0 = ed.doc, pid0 = ed.pid, json0 = JSON.stringify(ed.doc), n0 = (await DB.all('projects')).length;
    const base = { app: 'beagu-studio', schemaVersion: 1, kind: 'thumb', name: 'Roto', images: {} };
    const casos = {
      'no es JSON': 'esto no es json {{{',
      'sin capas': JSON.stringify({ ...base, doc: { bg: 'x' } }),
      'doc nulo': JSON.stringify({ ...base, doc: null }),
      'capa nula': JSON.stringify({ ...base, doc: { layers: [null, 5] } }),
      'capa sin tipo': JSON.stringify({ ...base, doc: { layers: [{ text: 'hola' }] } }),
      'versión nueva': JSON.stringify({ ...base, schemaVersion: 99, doc: { layers: [] } }),
      'otro módulo': JSON.stringify({ ...base, kind: 'motion', doc: { layers: [] } }),
      'otra app': JSON.stringify({ ...base, app: 'otra', doc: { layers: [] } }),
    };
    const out = {};
    for (const [nombre, texto] of Object.entries(casos)) {
      await ed.importProject(new File([texto], 'copia.json', { type: 'application/json' }));
      out[nombre] = { mismoDoc: ed.doc === doc0, mismoPid: ed.pid === pid0, mismoJson: JSON.stringify(ed.doc) === json0, aviso: (document.getElementById('toast') || {}).textContent || '' };
    }
    const n1 = (await DB.all('projects')).length;
    // una copia buena, hecha con la propia app, sí se abre (con proyecto nuevo)
    let guardado = null; const exp = await import('/src/services/export.js'); exp.setDownloads({ async save({ data }) { guardado = data; } });
    await ed.exportProject();
    await ed.importProject(new File([guardado], 'buena.json', { type: 'application/json' }));
    return { out, n0, n1, buenaAbre: ed.pid !== pid0, buenaAviso: document.getElementById('toast').textContent };
  });
  for (const [nombre, c] of Object.entries(r.out)) { expect(c, nombre).toMatchObject({ mismoDoc: true, mismoPid: true, mismoJson: true }); expect(c.aviso, nombre).not.toBe(''); }
  expect(r.out['versión nueva'].aviso).toContain('otra versión');
  expect(r.out['otro módulo'].aviso).toContain('otro módulo');
  expect(r.out['capa nula'].aviso).toContain('dañada');
  expect(r.n1).toBe(r.n0); // ni un proyecto nuevo
  expect(r.buenaAbre).toBe(true);
  expect(r.buenaAviso).toContain('Proyecto importado');
});

test('C-15: con una exportación en marcha no se cambia de proyecto ni se abren la lista o las plantillas', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.miniaturas, { DB } = await import('/src/services/db.js'), exp = await import('/src/services/export.js');
    await ed.saveNow();
    const pid0 = ed.pid, doc0 = ed.doc, rec = await DB.get('projects', pid0);
    exp.holdExport(true);
    const nuevo = await ed.newProject(window.__CS.THUMB_TEMPLATES[0].build(), 'No debería');
    const carga = await ed.loadRecord(rec);
    const porId = await ed.openProjectById(pid0);
    await ed.openProjects(); const lista = !!document.querySelector('dialog[open]');
    ed.openTemplates(); const plantillas = !!document.querySelector('dialog[open]');
    const aviso = document.getElementById('toast').textContent;
    const quieto = ed.doc === doc0 && ed.pid === pid0;
    exp.holdExport(false);
    const libre = await ed.newProject(window.__CS.THUMB_TEMPLATES[0].build(), 'Ahora sí');
    return { nuevo, carga, porId, lista, plantillas, aviso, quieto, libre, cambia: ed.pid !== pid0 };
  });
  expect(r).toEqual({ nuevo: false, carga: false, porId: false, lista: false, plantillas: false, aviso: 'Espera a que termine la exportación.', quieto: true, libre: true, cambia: true });
});

test('C-22: un proyecto guardado dañado no deja la app sin arrancar: se abre uno nuevo y se ofrece descargar el dañado', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await page.evaluate(async () => {
    const { DB, LS } = await import('/src/services/db.js');
    await DB.put('projects', { id: 'dañado', schemaVersion: 1, kind: 'thumb', name: 'Roto', updated: Date.now(), doc: null, thumb: '' });
    LS.set('beagu-studio-last-thumb', 'dañado');
  });
  await recargar(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.miniaturas, { DB, LS } = await import('/src/services/db.js');
    return { pid: ed.pid, capas: ed.doc && ed.doc.layers.length, ultimo: LS.get('beagu-studio-last-thumb', null), sigueGuardado: !!(await DB.get('projects', 'dañado')), motion: !!window.__CS.MODS.motion.doc };
  });
  expect(r.pid).not.toBe('dañado');
  expect(r.capas).toBeGreaterThan(0);
  expect(r.ultimo).toBe(r.pid);
  expect(r.sigueGuardado).toBe(true);
  expect(r.motion).toBe(true);
  const aviso = page.locator('#toast');
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText('estaba dañado');
  const [descarga] = await Promise.all([page.waitForEvent('download'), aviso.getByRole('button', { name: 'Descargar el proyecto dañado (.json)' }).click()]);
  expect(descarga.suggestedFilename()).toBe('Roto-dañado.json');
});

test('C-6: un medio que termina de importarse en otro proyecto no se cuela en el que está abierto', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
    const cv = document.createElement('canvas'); cv.width = 20; cv.height = 20; cv.getContext('2d').fillRect(0, 0, 20, 20);
    const foto = () => new Promise(r => cv.toBlob(b => r(new File([b], 'foto-lenta.png', { type: 'image/png' }))));
    await ed.saveNow();
    const pid0 = ed.pid, antes = (ed.doc.media || []).length;
    const p = ed.importFile(await foto()); // empieza en este proyecto…
    ed.pid = 'otro-proyecto'; // …y mientras tanto se abre otro
    const m = await p; ed.pid = pid0;
    const rec = await DB.get('projects', pid0);
    return { m, mediaAbierto: (ed.doc.media || []).length - antes, enRegistro: (rec.doc.media || []).filter(x => x.name === 'foto-lenta.png').length, aviso: document.getElementById('toast').textContent };
  });
  expect(r.m).toBeNull();
  expect(r.mediaAbierto).toBe(0);
  expect(r.enRegistro).toBe(1); // el medio no se pierde: queda en el proyecto donde se pidió
  expect(r.aviso).toContain('donde lo pediste');
});

test('C-7: deshacer mientras se transcribe no tira la transcripción', async ({ page }) => {
  const CON_WHISPER = { ...ESTADO, whisper: { listo: true, modelo: 'large-v3', gpu: 'cpu' } };
  const P = (texto, desde, hasta) => ({ texto, desde, hasta });
  const FRASES = [{ desde: 0.2, hasta: 0.9, texto: 'Hola a todos', palabras: [P('Hola', 0.2, 0.4), P('a', 0.4, 0.5), P('todos', 0.5, 0.9)] }];
  const RESULTADO = { idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', segundosDeProceso: 1, duracion: 2, desde: 0, frases: FRASES, segmentos: FRASES };
  await simularServidor(page, { estado: CON_WHISPER });
  const estado = { acabar: false };
  await page.route(/\/api\/transcribir$/, r => json(r, { trabajo: 'cccccccccccc' }, 202));
  await page.route(/\/api\/trabajos\/cccccccccccc$/, r => json(r, estado.acabar ? { id: 'c', estado: 'listo', progreso: 1, resultado: RESULTADO } : { id: 'c', estado: 'en curso', progreso: .3, mensaje: 'Transcribiendo…' }));
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page);
  await page.evaluate(async b64 => {
    const ed = window.__CS.MODS.motion, bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await ed.addFile(new File([u], 'toma.mp4', { type: 'video/mp4' }), null);
  }, b64);
  await page.getByRole('tab', { name: 'Medios' }).click();
  await page.locator('.mediapool .media .mtrans').click();
  await expect(page.locator('.transc')).toBeVisible();
  // Ctrl+Z en mitad de la transcripción: el documento pasa a ser otro objeto
  const mismoDoc = await page.evaluate(() => { const ed = window.__CS.MODS.motion, antes = ed.doc; ed.undo(); return ed.doc === antes; });
  expect(mismoDoc).toBe(false);
  estado.acabar = true;
  await expect(page.locator('.transc')).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator('#toast')).toContainText('Subtítulos listos');
  await expect(page.locator('#toast')).not.toContainText('cambiado de proyecto');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.filter(L => L.type === 'subtitulos').length)).toBe(1);
});

/* ---------- K.4 · los fallos de guardado se ven ---------- */
test('C-3: una transacción abortada rechaza (no se queda colgada) y un fallo al abrir no se cachea', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const { DB } = await import('/src/services/db.js');
    // abortar sin ninguna petición pendiente (como una cuota al confirmar): solo salta «abort»
    const abortada = await Promise.race([
      DB.tx('projects', 'readwrite', s => { s.transaction.abort(); }).then(() => 'ok', e => 'rechazada:' + (e && e.name)),
      new Promise(r => setTimeout(() => r('colgada'), 1500)),
    ]);
    // open() falla una vez: el siguiente intento vuelve a probar
    const db0 = await DB.open(); db0.close(); DB._db = null;
    const real = indexedDB.open; let n = 0;
    indexedDB.open = function (...a) { n++; if (n === 1) throw new Error('boom'); return real.apply(this, a); };
    const primero = await DB.get('projects', 'no-existe').then(() => 'ok', e => 'rechazado:' + e.message);
    const segundo = await DB.get('projects', 'no-existe').then(v => (v === undefined ? 'ok' : 'otro'), e => 'rechazado:' + e.message);
    delete indexedDB.open;
    return { abortada, primero, segundo, intentos: n };
  });
  expect(r.abortada).toMatch(/^rechazada:/);
  expect(r.primero).toBe('rechazado:boom');
  expect(r.segundo).toBe('ok');
  expect(r.intentos).toBe(2);
});

test('C-3: la barra de título dice «Guardado hh:mm», «Guardando…» o «Sin guardar» (en rojo si falló) y el fallo avisa sin irse solo', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const barra = page.locator('#mod-miniaturas .savestate');
  await expect(barra).toHaveText('Guardado 12:00'); // la hora fija de las pruebas
  const aviso = page.locator('#toast');
  // guardando: la escritura queda a medias
  await page.evaluate(async () => {
    const { DB } = await import('/src/services/db.js'); window.__DB = DB; window.__put = DB.put;
    DB.put = function (s, v) { return s === 'projects' ? new Promise(r => { window.__suelta = () => r(window.__put.call(DB, s, v)); }) : window.__put.call(DB, s, v); };
    const ed = window.__CS.MODS.miniaturas; ed.doc.layers[0].x += 1; ed.commit();
  });
  await expect(barra).toHaveText('Guardando…');
  await page.waitForFunction(() => typeof window.__suelta === 'function'); // la escritura ya ha empezado y está a medias
  await expect(barra).toHaveText('Guardando…');
  await page.evaluate(() => window.__suelta());
  await expect(barra).toHaveText('Guardado 12:00');
  // fallo de cuota: aviso persistente y «Sin guardar» en rojo
  await page.evaluate(() => { window.__DB.put = (s, v) => (s === 'projects' ? Promise.reject(new DOMException('lleno', 'QuotaExceededError')) : window.__put.call(window.__DB, s, v)); const ed = window.__CS.MODS.miniaturas; ed.doc.layers[0].x += 1; ed.commit(); });
  await expect(barra).toHaveText('Sin guardar');
  await expect(barra).toHaveClass(/error/);
  await expect(aviso).toContainText('No se ha podido guardar el proyecto: el navegador se ha quedado sin espacio');
  await expect(aviso.getByRole('button', { name: 'Cerrar' })).toBeVisible();
  // otro aviso lo tapa un momento, pero el persistente vuelve
  await page.evaluate(async () => { const { toast } = await import('/src/ui/dom.js'); toast('Otro aviso', 300); });
  await expect(aviso).toContainText('Otro aviso');
  await expect(aviso).toContainText('No se ha podido guardar el proyecto', { timeout: 3000 });
  // y cuando vuelve a funcionar, el indicador se recupera
  await page.evaluate(() => { window.__DB.put = window.__put; const ed = window.__CS.MODS.miniaturas; ed.doc.layers[0].x += 1; ed.commit(); });
  await expect(barra).toHaveText('Guardado 12:00');
  await expect(barra).not.toHaveClass(/error/);
});

test('C-3: una foto, un audio o un ajuste que no se guardan también avisan', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const textos = await page.evaluate(async () => {
    const { DB, LS } = await import('/src/services/db.js'), { registerCanvas } = await import('/src/services/images.js'), { newCanvas } = await import('/src/core/base.js');
    const toastTxt = () => document.getElementById('toast').textContent;
    const put = DB.put; DB.put = (s, v) => (s === 'images' ? Promise.reject(new DOMException('lleno', 'QuotaExceededError')) : put.call(DB, s, v));
    registerCanvas(newCanvas(10, 10), 'foto-sin-sitio');
    await new Promise(r => setTimeout(r, 300));
    const foto = toastTxt();
    DB.put = put;
    const set = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('lleno', 'QuotaExceededError'); };
    LS.set('prueba-k4', 1);
    Storage.prototype.setItem = set;
    return { foto, ajuste: toastTxt() };
  });
  expect(textos.foto).toContain('No se ha podido guardar una foto o un audio');
  expect(textos.ajuste).toContain('No se ha podido guardar los ajustes');
});

test('C-3: al arrancar pide almacenamiento persistente y avisa si el navegador está por encima del 80 %', async ({ page }) => {
  await page.addInitScript(() => {
    window.__persist = 0;
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: async () => { window.__persist++; return true; }, estimate: async () => ({ usage: 85, quota: 100 }) } });
  });
  await abrirApp(page, 'miniaturas');
  await expect(page.locator('#toast')).toContainText('85 %', { timeout: 5000 });
  await expect(page.locator('#toast')).toContainText('descarga copias');
  expect(await page.evaluate(() => window.__persist)).toBe(1);
});

test('C-3: con poco espacio ocupado no se avisa de nada', async ({ page }) => {
  await page.addInitScript(() => {
    window.__persist = 0;
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: async () => { window.__persist++; return false; }, estimate: async () => ({ usage: 10, quota: 100 }) } });
  });
  await abrirApp(page, 'miniaturas');
  await page.waitForFunction(() => window.__persist === 1);
  await page.waitForTimeout(300);
  await expect(page.locator('#toast')).toBeHidden();
});

/* ---------- K.7 · un medio cuyo archivo ya no está se avisa en el panel Medios, en la línea de tiempo y en el inspector ---------- */
/* proyecto con un vídeo que apunta a medios/no-existe.mp4 (404), una foto que no está en el navegador y otra foto que sí está */
async function proyectoConMediosPerdidos(page) {
  await page.route('**/medios/no-existe.mp4', r => r.fulfill({ status: 404, body: '' }));
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults;
    const { registerCanvas } = await import('/src/services/images.js'), { newCanvas } = await import('/src/core/base.js');
    const cv = newCanvas(40, 30); cv.getContext('2d').fillRect(0, 0, 40, 30); registerCanvas(cv, 'm-foto-ok');
    const doc = { ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 8 };
    doc.media = [
      { id: 'm-video-falta', kind: 'video', name: 'Perdido.mp4', dur: 8, w: 1920, h: 1080, file: 'medios/no-existe.mp4' },
      { id: 'm-foto-falta', kind: 'image', name: 'Perdida.png', w: 40, h: 30 },
      { id: 'm-foto-ok', kind: 'image', name: 'Presente.png', w: 40, h: 30 },
    ];
    const V = ed.baseLayer({ ...D.video('m-video-falta', 'Perdido.mp4', ed.DW, .5625), id: 'clip-video', frame: true, fh: ed.DH, start: 0, end: 6, silent: true });
    const F = ed.baseLayer({ ...D.image('m-foto-falta', 300), id: 'clip-foto', start: 1, end: 5 });
    const O = ed.baseLayer({ ...D.image('m-foto-ok', 300), id: 'clip-ok', start: 1, end: 5 });
    doc.layers = [V, F, O];
    await ed.newProject(doc, 'Medios perdidos');
  });
}
const tarjeta = (page, nombre) => page.locator('#mod-motion .medialist > li.media').filter({ hasText: nombre });
const clipDe = (page, id) => page.locator(`#mod-motion .tlbar[data-id="${id}"]`);

test('K.7: la tarjeta de un medio sin archivo lleva borde rojo y «Falta el archivo»; las demás, no', async ({ page }) => {
  await proyectoConMediosPerdidos(page);
  await expect(page.locator('#mod-motion .medialist > li.media')).toHaveCount(3);
  const falta = tarjeta(page, 'Perdido.mp4');
  await expect(falta).toHaveClass(/missing/);
  await expect(falta.locator('.mmiss')).toHaveText('Falta el archivo');
  const peligro = await page.evaluate(() => { const t = document.createElement('i'); t.style.color = 'var(--danger)'; document.body.append(t); const c = getComputedStyle(t).color; t.remove(); return c; });
  expect(await falta.evaluate(e => getComputedStyle(e).borderTopColor)).toBe(peligro); // el color es la variable --danger
  await expect(tarjeta(page, 'Perdida.png')).toHaveClass(/missing/); // una foto que no está en el navegador también
  await expect(tarjeta(page, 'Presente.png')).not.toHaveClass(/missing/);
  await expect(tarjeta(page, 'Presente.png').locator('.mmiss')).toHaveCount(0);
});

test('K.7: el clip de un medio sin archivo sale rayado en rojo, con ⚠ y un tooltip', async ({ page }) => {
  await proyectoConMediosPerdidos(page);
  const clip = clipDe(page, 'clip-video');
  await expect(clip).toHaveClass(/missing/);
  await expect(clip.locator('.tlwarn')).toHaveText('⚠');
  await expect(clip).toHaveAttribute('title', /Falta el archivo/);
  expect(await clip.evaluate(e => getComputedStyle(e).backgroundImage)).toContain('repeating-linear-gradient');
  await expect(clipDe(page, 'clip-foto')).toHaveClass(/missing/);
  await expect(clipDe(page, 'clip-ok')).not.toHaveClass(/missing/);
  await expect(clipDe(page, 'clip-ok').locator('.tlwarn')).toHaveCount(0);
});

test('K.7: el inspector de un clip sin archivo avisa y ofrece «Buscar archivo…» y «Quitar el medio»', async ({ page }) => {
  await proyectoConMediosPerdidos(page);
  const aviso = page.locator('#mod-motion .missingbox');
  await clipDe(page, 'clip-video').click();
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText('Falta el archivo de «Perdido.mp4»');
  await expect(aviso.getByRole('button', { name: 'Buscar archivo…' })).toBeVisible();
  await expect(aviso.getByRole('button', { name: 'Quitar el medio' })).toBeVisible();
  await clipDe(page, 'clip-ok').click();
  await expect(aviso).toHaveCount(0);
});

test('K.7: «Buscar archivo…» reasigna el medio manteniendo su id y sus clips', async ({ page }) => {
  await proyectoConMediosPerdidos(page);
  await clipDe(page, 'clip-foto').click();
  const png = Buffer.from(await page.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48; const c = cv.getContext('2d'); c.fillStyle = '#e33'; c.fillRect(0, 0, 64, 48); return cv.toDataURL('image/png').split(',')[1]; }), 'base64');
  const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#mod-motion .missingbox').getByRole('button', { name: 'Buscar archivo…' }).click()]);
  await selector.setFiles({ name: 'encontrada.png', mimeType: 'image/png', buffer: png });
  await expect(tarjeta(page, 'Perdida.png')).not.toHaveClass(/missing/);
  await expect(clipDe(page, 'clip-foto')).not.toHaveClass(/missing/);
  await expect(page.locator('#mod-motion .missingbox')).toHaveCount(0);
  const r = await page.evaluate(async () => {
    const d = window.__CS.MODS.motion.doc, { IMG } = await import('/src/engine/assets.js'), { DB } = await import('/src/services/db.js');
    return { medios: d.media.map(m => m.id), capas: d.layers.map(L => [L.id, L.src]), w: d.media.find(m => m.id === 'm-foto-falta').w, enMemoria: IMG.has('m-foto-falta'), enDisco: !!(await DB.get('images', 'm-foto-falta')) };
  });
  expect(r.medios).toEqual(['m-video-falta', 'm-foto-falta', 'm-foto-ok']); // mismo id y mismo orden
  expect(r.capas).toEqual([['clip-video', 'm-video-falta'], ['clip-foto', 'm-foto-falta'], ['clip-ok', 'm-foto-ok']]);
  expect(r.w).toBe(64); // el medio toma el tamaño del archivo nuevo
  expect(r.enMemoria && r.enDisco).toBe(true);
  // un archivo de otro tipo no vale
  await clipDe(page, 'clip-video').click();
  const [selector2] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#mod-motion .missingbox').getByRole('button', { name: 'Buscar archivo…' }).click()]);
  await selector2.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('#toast')).toContainText('no es un vídeo');
  await expect(tarjeta(page, 'Perdido.mp4')).toHaveClass(/missing/);
});

test('K.7: «Quitar el medio» lo quita con sus clips y se puede deshacer', async ({ page }) => {
  await proyectoConMediosPerdidos(page);
  await clipDe(page, 'clip-video').click();
  await page.locator('#mod-motion .missingbox').getByRole('button', { name: 'Quitar el medio' }).click();
  const estado = () => page.evaluate(() => { const d = window.__CS.MODS.motion.doc; return { medios: d.media.map(m => m.id), capas: d.layers.map(L => L.id) }; });
  expect(await estado()).toEqual({ medios: ['m-foto-falta', 'm-foto-ok'], capas: ['clip-foto', 'clip-ok'] });
  await expect(tarjeta(page, 'Perdido.mp4')).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('quitado con 1 clip');
  await page.locator('#toast').getByRole('button', { name: 'Deshacer' }).click();
  expect(await estado()).toEqual({ medios: ['m-video-falta', 'm-foto-falta', 'm-foto-ok'], capas: ['clip-video', 'clip-foto', 'clip-ok'] });
  await expect(tarjeta(page, 'Perdido.mp4')).toHaveClass(/missing/); // vuelve con su aviso
  await expect(clipDe(page, 'clip-video')).toHaveClass(/missing/);
});

test('K.7: si el archivo vuelve a estar en medios/, al comprobar de nuevo el aviso desaparece', async ({ page }) => {
  await proyectoConMediosPerdidos(page);
  await expect(tarjeta(page, 'Perdido.mp4')).toHaveClass(/missing/);
  await page.route('**/medios/no-existe.mp4', r => r.fulfill({ status: 200, contentType: 'video/mp4', body: 'x' }));
  await page.evaluate(() => window.__CS.MODS.motion.checkMissing());
  await expect(tarjeta(page, 'Perdido.mp4')).not.toHaveClass(/missing/);
  await expect(clipDe(page, 'clip-video')).not.toHaveClass(/missing/);
  await expect(tarjeta(page, 'Perdida.png')).toHaveClass(/missing/); // la otra sigue perdida
});
