// Pistas P3: edición tipo DaVinci (sobrescribir al soltar, insertar y alargar), menú de las cabeceras, compactar pistas y ojo, candado y silencio por pista.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

/* V1: «base» 0–8; V2: «uno» 1–4 y «dos» 5–7; V3: «tres» 2–6; A1: «voz» 0–6 (sin archivo) */
async function preparar(page) {
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 10 }, 'P3'); ed.T.setPlaying(false); ed.T.t = 0;
    const d = ed.doc, T = await import('/src/model/tracks.js');
    d.layers = []; d.tracks = [];
    const v = [1, 2, 3].map(() => T.addTrack(d, 'video')), a1 = T.addTrack(d, 'audio');
    for (const [id, s, e, t] of [['base', 0, 8, v[0]], ['uno', 1, 4, v[1]], ['dos', 5, 7, v[1]], ['tres', 2, 6, v[2]]]) {
      const L = ed.baseLayer({ ...window.__CS.editorDefaults.shape('rect', 1), id, start: s, end: e, w: 300, h: 200, fill: '#FF0000' }); L.track = t.id; d.layers.push(L);
    }
    const A = ed.baseLayer(window.__CS.editorDefaults.audio('m-a', 'voz')); Object.assign(A, { id: 'voz', start: 0, end: 6, from: 0, track: a1.id }); d.layers.push(A);
    (d.media || (d.media = [])).push({ id: 'm-a', kind: 'audio', name: 'voz', dur: 6 });
    ed.sel = null; ed.commit(); ed.refresh(true);
  });
}
const estado = (page, ids) => page.evaluate(ids => { const ed = window.__CS.MODS.motion; return ids.map(id => { const L = ed.layer(id); return L ? [Math.round(L.start * 100) / 100, Math.round(L.end * 100) / 100] : null; }); }, ids);
const pasos = page => page.evaluate(() => window.__CS.MODS.motion.history.past.length);
const caja = (page, id) => page.locator(`#mod-motion .tlbar[data-id="${id}"]`).boundingBox();
const unSeg = async page => (await page.locator('#mod-motion .tltracks').boundingBox()).width / 15; // 10 s + 5 s libres tras el final
const arrastrar = async (page, id, dx, dy, parte = 'm') => {
  const b = await caja(page, id), x = parte === 'r' ? b.x + b.width - 3 : b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 6 }); await page.mouse.up();
};

test('alargar un clip sobrescribe lo que tiene delante en su pista (un solo Deshacer)', async ({ page }) => {
  await preparar(page);
  const p0 = await pasos(page), sp = await unSeg(page);
  await arrastrar(page, 'uno', 2 * sp, 0, 'r'); // «uno» pasa de 1–4 a 1–6: tapa el principio de «dos» (5–7)
  const [uno, dos] = await estado(page, ['uno', 'dos']);
  expect(uno[1]).toBeGreaterThan(5.7); expect(dos[0]).toBeCloseTo(uno[1], 1); expect(dos[1]).toBe(7);
  expect((await pasos(page)) - p0).toBe(1);
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect(await estado(page, ['uno', 'dos'])).toEqual([[1, 4], [5, 7]]);
});

test('soltar un clip en medio de otro lo parte en dos; si lo tapa del todo, desaparece', async ({ page }) => {
  await preparar(page);
  const p0 = await pasos(page), h = (await page.locator('#mod-motion .tlrow.tk-video').first().boundingBox()).height + 2;
  await arrastrar(page, 'uno', 0, h); // «uno» (1–4) baja de V2 a V1, sobre «base» (0–8): «base» queda en 0–1 y 4–8
  const partes = await page.evaluate(() => { const ed = window.__CS.MODS.motion, V1 = ed.doc.tracks.find(t => t.name === 'V1'); return ed.doc.layers.filter(l => l.track === V1.id).map(l => [l.start, l.end]).sort((a, b) => a[0] - b[0]); });
  expect(partes).toEqual([[0, 1], [1, 4], [4, 8]]);
  expect((await pasos(page)) - p0).toBe(1);
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect(await estado(page, ['base', 'uno'])).toEqual([[0, 8], [1, 4]]);
  // un clic sin mover no cambia nada
  await arrastrar(page, 'dos', 0, 0);
  expect(await estado(page, ['dos'])).toEqual([[5, 7]]);
  // un clip que cubre del todo a otro lo hace desaparecer: «base» (0–8) en V1 recortado a 0–8 cubre «tres» si baja con él
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, T = ed.doc.tracks.find(t => t.name === 'V3'), L = ed.layer('base'); L.track = T.id; L.start = 1; L.end = 7; ed.dropClips([[L, null]]); ed.commit(); ed.refresh(true); });
  expect(await estado(page, ['tres', 'base'])).toEqual([null, [1, 7]]);
});

test('un medio soltado en una pista de audio la ocupa y sobrescribe lo que hay (insertar)', async ({ page }) => {
  await preparar(page);
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, A1 = ed.doc.tracks.find(t => t.kind === 'audio');
    ed.placeMedia({ id: 'm-a', kind: 'audio', name: 'voz', dur: 2 }, { t: 2, track: A1.id });
    return ed.doc.layers.filter(l => l.track === A1.id).map(l => [Math.round(l.start * 100) / 100, Math.round(l.end * 100) / 100, Math.round((l.from || 0) * 100) / 100]).sort((a, b) => a[0] - b[0]);
  });
  expect(r).toEqual([[0, 2, 0], [2, 4, 0], [4, 6, 4]]); // «voz» 0–6 queda en 0–2 y 4–6 (esta sigue en el segundo 4 del archivo)
  // sin pista, se pone donde cabe (la pista de audio libre más baja: A2 si A1 está ocupada)
  const n = await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.T.t = 1; const L = ed.placeMedia({ id: 'm-a', kind: 'audio', name: 'voz', dur: 2 }); return ed.doc.tracks.find(t => t.id === L.track).name; });
  expect(n).toBe('A2');
});

test('clic derecho en una cabecera: añadir pista encima o debajo, cambiar el nombre y eliminar (vacía, o con aviso)', async ({ page }) => {
  await preparar(page);
  const nombres = () => page.evaluate(() => [...document.querySelectorAll('#mod-motion .tlhdr[data-track] .tlhname')].map(e => e.textContent));
  expect(await nombres()).toEqual(['V3', 'V2', 'V1', 'A1']);
  const hdr = n => page.locator('#mod-motion .tlhdr.tk-video', { hasText: new RegExp('^' + n + '$') });
  await hdr('V2').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Añadir pista encima' }).click();
  expect(await nombres()).toEqual(['V4', 'V3', 'V2', 'V1', 'A1']);
  // lo que estaba en V3 («tres») pasa a V4 sin moverse: se ve igual (se vuelven a numerar solo los nombres de serie)
  expect(await page.evaluate(() => { const d = window.__CS.MODS.motion.doc; return d.tracks.find(t => t.id === d.layers.find(l => l.id === 'tres').track).name; })).toBe('V4');
  await hdr('V1').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Añadir pista debajo' }).click();
  expect(await nombres()).toEqual(['V5', 'V4', 'V3', 'V2', 'V1', 'A1']);
  // cambiar el nombre desde el menú
  await hdr('V1').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cambiar nombre…' }).click();
  await page.locator('#mod-motion .dialoghost input').fill('Metraje'); await page.keyboard.press('Enter');
  expect((await nombres())[4]).toBe('Metraje');
  // eliminar una vacía (V4, entre V3 y V5): sin aviso
  const vacia = await page.evaluate(() => { const d = window.__CS.MODS.motion.doc; return d.tracks.filter(t => t.kind === 'video').filter(t => !d.layers.some(l => l.track === t.id)).length; });
  expect(vacia).toBe(2);
  await page.locator('#mod-motion .tlhdr.tk-video', { hasText: /^V4$/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Eliminar pista', exact: true }).click();
  expect(await nombres()).toEqual(['V4', 'V3', 'V2', 'Metraje', 'A1']);
  // eliminar una con clips pide confirmación y se lleva sus clips (un solo Deshacer)
  await page.locator('#mod-motion .tlhdr.tk-video', { hasText: /^V4$/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Eliminar pista y sus 1 clips/ }).click();
  await page.getByRole('button', { name: /Eliminar la pista y su clip/ }).click();
  expect(await page.evaluate(() => !!window.__CS.MODS.motion.layer('tres'))).toBe(false);
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect(await page.evaluate(() => !!window.__CS.MODS.motion.layer('tres'))).toBe(true);
});

test('compactar pistas junta los clips que no se solapan sin cambiar lo que se ve', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#102030', dur: 10 }, 'Compactar'); ed.T.setPlaying(false);
    const d = ed.doc, T = await import('/src/model/tracks.js');
    d.layers = []; d.tracks = [];
    // A (0–2) en V1, X (0–5) en V2, B (3–5) en V3 y C (6–8) en V4: B no puede bajar sin quedar por debajo de X (coinciden en el tiempo); C no coincide con nada y baja a V1
    const mk = (id, s, e, x, color) => { const L = ed.baseLayer({ ...window.__CS.editorDefaults.shape('rect', 1), id, start: s, end: e, x, y: 540, w: 700, h: 700, fill: color }); return L; };
    const sets = [['a', 0, 2, 700, '#FF0000'], ['x', 0, 5, 960, '#00FF00'], ['b', 3, 5, 1100, '#0000FF'], ['c', 6, 8, 1100, '#FFFF00']];
    for (const [id, s, e, x, c] of sets) { const L = mk(id, s, e, x, c); L.track = T.addTrack(d, 'video').id; d.layers.push(L); }
    const pix = t => { const cv = document.createElement('canvas'); cv.width = 192; cv.height = 108; const c = cv.getContext('2d'); c.scale(.1, .1); window.__CS.renderScene(c, JSON.parse(JSON.stringify(d)), { motion: true, DW: 1920, DH: 1080, t }); return cv.toDataURL(); };
    const antes = [1, 4, 7].map(pix), n0 = d.tracks.length, quitadas = T.compactTracks(d), despues = [1, 4, 7].map(pix);
    const nom = id => d.tracks.find(t => t.id === d.layers.find(l => l.id === id).track).name;
    return { n0, quitadas, n: d.tracks.length, igual: antes.every((p, i) => p === despues[i]), a: nom('a'), x: nom('x'), b: nom('b'), c: nom('c') };
  });
  expect(r.n0).toBe(4);
  expect(r.igual).toBe(true);
  expect(r.quitadas).toBe(r.n0 - r.n);
  expect(r.n).toBeLessThan(r.n0); // se ha ganado al menos una pista (c baja a V1 con «a»)
  expect(r.a).toBe('V1'); expect(r.c).toBe('V1'); expect(r.x).toBe('V2'); expect(r.b).toBe('V3');
});

test('ojo, candado y silencio por pista: la pista oculta no se dibuja, la bloqueada no se elige en el lienzo y la silenciada no suena', async ({ page }) => {
  await preparar(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, d = ed.doc, M = await import('/src/services/media.js');
    const pix = () => { ed.T.t = 3; const cv = document.createElement('canvas'); cv.width = 192; cv.height = 108; const c = cv.getContext('2d'); c.scale(.1, .1); window.__CS.renderScene(c, JSON.parse(JSON.stringify(d)), { motion: true, DW: 1920, DH: 1080, t: 3 }); return [...c.getImageData(96, 54, 1, 1).data].slice(0, 3); };
    const V = n => d.tracks.find(t => t.name === n), out = {};
    out.visible = pix();
    for (const n of ['V1', 'V2', 'V3']) ed.toggleTrack(V(n), 'hidden');
    out.oculta = pix();
    for (const n of ['V1', 'V2', 'V3']) ed.toggleTrack(V(n), 'hidden');
    ed.T.t = 3; out.pickAntes = !!ed.pick(960, 540);
    for (const n of ['V1', 'V2', 'V3']) ed.toggleTrack(V(n), 'locked');
    out.pickBloq = !!ed.pick(960, 540);
    out.suena = M.hasSound(d); ed.toggleTrack(d.tracks.find(t => t.kind === 'audio'), 'muted'); out.callada = M.hasSound(d);
    return out;
  });
  expect(r.visible[0]).toBeGreaterThan(200); // rojo
  expect(r.oculta[0]).toBeLessThan(60); // solo el fondo
  expect(r.pickAntes).toBe(true); expect(r.pickBloq).toBe(false);
  expect(r.suena).toBe(true); expect(r.callada).toBe(false);
  // y en la interfaz los botones reflejan el estado
  await expect(page.locator('#mod-motion .tlhdr.tk-audio button.mute.on')).toHaveCount(1);
  await expect(page.locator('#mod-motion .tlhdr.tk-video button.lock.on')).toHaveCount(3);
});
