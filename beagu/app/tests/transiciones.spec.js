// Transiciones entre dos clips seguidos de una pista (22/12/2026): se guardan en el que entra, no cambian tiempos ni sonido, y se ponen con un clic en el corte.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { hacerMp4, simularServidor } = require('./servidor-simulado');

process.env.BEAGU_CONECTOR_PRUEBAS = '1';
test.use({ viewport: { width: 1440, height: 900 } });

/* dos fotos lisas seguidas en V1 (A roja 0–3 s, B azul 3–6 s) y una suelta más tarde (C verde 8–10 s) */
async function montar(page, trans = null) {
  await abrirApp(page, 'motion');
  await page.evaluate(async trans => {
    const ed = window.__CS.MODS.motion, I = await import('/src/services/images.js'), T = await import('/src/model/tracks.js');
    const foto = col => { const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d'); c.fillStyle = col; c.fillRect(0, 0, 1920, 1080); return I.registerCanvas(cv); };
    await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#00ff00', dur: 10, fps: 30 }, 'Transiciones'); ed.T.setPlaying(false);
    const mk = (id, col, s, e) => ({ ...ed.baseLayer(window.__CS.editorDefaults.image()), id, name: id, type: 'image', src: foto(col), start: s, end: e, x: 960, y: 540, w: 1920, fh: 1080, frame: true, zoom: 1, ox: 0, oy: 0, inAnim: 'none', outAnim: 'none', shadow: false });
    ed.doc.layers = [mk('A', '#ff0000', 0, 3), mk('B', '#0000ff', 3, 6), mk('C', '#008800', 8, 10)]; T.ensureTracks(ed.doc);
    for (const L of ed.doc.layers) L.track = ed.doc.layers[0].track; if (trans) ed.doc.layers[1].trans = trans;
    ed.history.reset(JSON.stringify(ed.doc)); ed.refresh(true); ed.timeline.build();
  }, trans);
}
/* color [r, g, b] en un punto (fracciones) del fotograma t */
const color = (page, t, x = .5, y = .5) => page.evaluate(([t, x, y]) => { const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d', { willReadFrequently: true }); window.__CS.renderScene(c, window.__CS.MODS.motion.doc, { motion: true, DW: 1920, DH: 1080, t }); return [...c.getImageData(Math.round(x * 1919), Math.round(y * 1079), 1, 1).data].slice(0, 3); }, [t, x, y]);
const doc = page => page.evaluate(() => JSON.parse(JSON.stringify(window.__CS.MODS.motion.doc)));

test('cada transición: antes y después se ven los clips enteros, y en medio lo que toca, sin que asome el fondo', async ({ page }) => {
  await montar(page);
  const pon = t => page.evaluate(t => { window.__CS.MODS.motion.doc.layers[1].trans = t; }, t), rojo = [255, 0, 0], azul = [0, 0, 255];
  for (const tipo of ['fundido', 'negro', 'destello', 'zoom', 'latigazo', 'empuje', 'barrido', 'circulo']) {
    await pon({ tipo, dur: 1 }); expect(await color(page, 1.9), tipo).toEqual(rojo); expect(await color(page, 4.2), tipo).toEqual(azul);
    for (const t of [2.6, 2.95, 3.05, 3.3, 3.5, 3.8]) for (const x of [.02, .5, .98]) expect((await color(page, t, x))[1] < 90 || tipo === 'destello', `${tipo} ${t} ${x}`).toBe(true); // el fondo es verde
  }
  await pon({ tipo: 'fundido', dur: 1 }); const m = await color(page, 3.5); expect(Math.abs(m[0] - 128)).toBeLessThan(4); expect(Math.abs(m[2] - 128)).toBeLessThan(4);
  await pon({ tipo: 'negro', dur: 1 }); expect(await color(page, 3.0)).toEqual([0, 0, 0]);
  await pon({ tipo: 'empuje', dur: 1 }); expect(await color(page, 3.5, .1)).toEqual(rojo); expect(await color(page, 3.5, .9)).toEqual(azul);
  await pon({ tipo: 'barrido', dur: 1 }); expect(await color(page, 3.5, .1)).toEqual(azul); expect(await color(page, 3.5, .9)).toEqual(rojo);
  await pon({ tipo: 'circulo', dur: 1 }); expect(await color(page, 3.5, .5)).toEqual(azul); expect(await color(page, 3.5, .02, .05)).toEqual(rojo);
});

test('solo vale entre clips pegados de la misma pista; el documento no cambia y no dura más que los clips', async ({ page }) => {
  await montar(page, { tipo: 'fundido', dur: 1 });
  const r = await page.evaluate(async () => {
    const T = await import('/src/model/transitions.js'), d = window.__CS.MODS.motion.doc, antes = JSON.stringify(d), [A, B, C] = d.layers, x = T.conTransiciones(d);
    const o = { corte: T.cortes(d).map(c => [c.A.id, c.B.id, c.at]), igual: JSON.stringify(d) === antes, finA: x.layers.find(l => l.id === 'A').end };
    delete B.trans; C.trans = { tipo: 'zoom', dur: 1 }; o.suelta = T.conTransiciones(d) === d; // C no tiene nada justo antes
    C.start = 6; C.end = 6.4; C.trans = { tipo: 'fundido', dur: 2 }; o.corta = +T.duracion(B, C).toFixed(2);
    o.norm = [T.normTrans('zoom'), T.normTrans({ tipo: 'fundido', dur: 99 }), T.normTrans({ tipo: 'raro' }), T.normTrans(null)];
    B.trans = { tipo: 'fundido', dur: 1 }; B.hidden = true; delete C.trans; o.oculta = T.conTransiciones(d) === d; return o;
  });
  expect(r).toEqual({ corte: [['A', 'B', 3]], igual: true, finA: 4, suelta: true, corta: .36, norm: [{ tipo: 'zoom', dur: .5 }, { tipo: 'fundido', dur: 2 }, null, null], oculta: true });
});

test('se pone con un clic en el corte, enseña cómo queda, se cambia, se quita y se deshace', async ({ page }) => {
  await montar(page); const corte = page.locator('.tltrans[data-corte="B"]'); await expect(page.locator('.tltrans')).toHaveCount(1);
  await corte.click({ force: true }); await page.getByRole('menuitem', { name: 'Fundido', exact: true }).click();
  expect((await doc(page)).layers[1].trans).toEqual({ tipo: 'fundido', dur: .5 }); await expect(corte).toHaveClass(/on/); await expect(page.locator('.tltransdur')).toHaveCount(1);
  expect(await page.evaluate(() => { const T = window.__CS.MODS.motion.T; return [T.playing, T.t >= 2.2 && T.t < 4.2]; })).toEqual([true, true]); // la muestra
  await corte.click(); await page.getByRole('menuitem', { name: 'Que dure 1 s' }).click(); expect((await doc(page)).layers[1].trans.dur).toBe(1);
  await corte.click(); await page.getByRole('menuitem', { name: 'Quitar la transición' }).click(); expect((await doc(page)).layers[1].trans).toBeUndefined();
  await page.evaluate(() => window.__CS.MODS.motion.undo()); expect((await doc(page)).layers[1].trans).toEqual({ tipo: 'fundido', dur: 1 });
});

test('tecla T y menú del clip; «en todos los cortes»; sin cortes, lo explica', async ({ page }) => {
  await montar(page); await page.evaluate(() => { const ed = window.__CS.MODS.motion, C = ed.layer('C'); C.start = 6; C.end = 8; ed.T.t = 5.9; ed.commit(); ed.refresh(true); ed.timeline.build(); });
  await page.locator('.stage').first().focus(); await page.keyboard.press('t'); await page.getByRole('menuitem', { name: 'Zoom' }).click(); expect((await doc(page)).layers.map(l => l.trans && l.trans.tipo)).toEqual([undefined, undefined, 'zoom']);
  await page.locator('.tlbar[data-id="C"]').click({ button: 'right' }); await page.getByRole('menuitem', { name: 'Cambiar la transición con el clip anterior…' }).click();
  await page.getByRole('menuitem', { name: 'Poner la misma en todos los cortes' }).click(); expect((await doc(page)).layers.map(l => l.trans && l.trans.tipo)).toEqual([undefined, 'zoom', 'zoom']);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.doc.layers = [ed.layer('A')]; ed.commit(); ed.refresh(true); ed.T.setPlaying(false); }); await page.locator('.stage').first().focus(); await page.keyboard.press('t'); await expect(page.locator('#toast')).toContainText('dos vídeos o fotos seguidos');
});

test('al cortar un clip, la transición se queda en la primera mitad; se guarda y se vuelve a abrir', async ({ page }) => {
  await montar(page, { tipo: 'zoom', dur: .5 });
  const r = await page.evaluate(async () => { const ed = window.__CS.MODS.motion, K = await import('/src/engine/frame-key.js'); const k = [3.02, 3.1, 5].map(t => K.frameKey(ed.doc, t)); ed.setSelection(['B']); ed.T.t = 4.5; ed.splitSel(); return { t: ed.doc.layers.filter(l => l.start >= 3 && l.start < 6).map(l => l.trans || null), k, n: window.__CS.normalizeScene({ layers: [{ type: 'image', trans: { tipo: 'fundido', dur: '0.7' } }, { type: 'text', text: 'x', trans: 'zoom' }, { type: 'image', trans: 'nada' }] }, 'motion').layers.map(l => l.trans || null) }; });
  expect(r.t).toEqual([{ tipo: 'zoom', dur: .5 }, null]); expect(new Set(r.k).size).toBe(3); expect(r.n).toEqual([{ tipo: 'fundido', dur: .7 }, null, null]);
});

test('con vídeos: el que sale sigue corriendo por debajo, los dos se preparan al exportar y el sonido acaba en el corte', async ({ page }) => {
  await abrirApp(page, 'motion'); const b64 = await hacerMp4(page); await simularServidor(page);
  const r = await page.evaluate(async b64 => {
    const ed = window.__CS.MODS.motion, M = await import('/src/services/media.js'), T = await import('/src/model/tracks.js');
    await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 4, fps: 30 }, 'V'); ed.T.setPlaying(false);
    const it = await M.importMedia(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'v.mp4', { type: 'video/mp4' })); ed.doc.media = [it]; // rojo el primer segundo; verde el segundo
    const mk = (id, s, e, from) => ({ ...ed.baseLayer({}), id, type: 'video', name: id, src: it.id, file: 'v.mp4', start: s, end: e, from, x: 960, y: 540, w: 1920, ph: 9 / 16, inAnim: 'none', outAnim: 'none' });
    ed.doc.layers = [mk('A', 0, 1.4, 0), mk('B', 1.4, 2.4, 0)]; T.ensureTracks(ed.doc); ed.doc.layers[1].track = ed.doc.layers[0].track; ed.doc.layers[1].trans = { tipo: 'barrido', dur: .4 };
    const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d', { willReadFrequently: true });
    const ver = async t => { ed.T.t = t; await M.prepareVideos(ed.doc, t); window.__CS.renderScene(c, ed.doc, { motion: true, DW: 1920, DH: 1080, t }); return [.1, .9].map(x => { const [r, g] = c.getImageData(Math.round(x * 1919), 540, 1, 1).data; return r > g ? 'rojo' : g > 60 ? 'verde' : 'negro'; }); };
    return { medio: await ver(1.6), despues: await ver(2.0), clips: ed.doc.layers.map(l => [l.start, l.end]) };
  }, b64);
  expect(r).toEqual({ medio: ['rojo', 'verde'], despues: ['rojo', 'rojo'], clips: [[0, 1.4], [1.4, 2.4]] });
});

test('conector: «trans» en una capa y «transicion» en un tramo de short', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-tr-')); fs.mkdirSync(path.join(d, 'app')); fs.writeFileSync(path.join(d, 'app', 'index.html'), ''); process.env.BEAGU_STUDIO_DIR = d;
  try {
    const c = require('../conector/server/index.js'), capa = (id, start, end, x = {}) => ({ type: 'image', start, end, pista: 'V1', name: id, ...x }), escena = t => ({ bg: 'solido', dur: 4, layers: [capa('a', 0, 2), capa('b', 2, 4, { trans: t })] });
    const ok = c.callTool('crear_animacion', { nombre: 'Con transición', escena: escena({ tipo: 'fundido', dur: .5 }) }); expect(ok).not.toContain('«trans»');
    expect(() => c.callTool('crear_animacion', { nombre: 'Mal', escena: escena({ tipo: 'explosion' }) })).toThrow('«trans» tiene que ser');
    expect(c.callTool('guia_beagu_studio', { seccion: 'capas' })).toContain('latigazo'); expect(c.callTool('guia_beagu_studio', { seccion: 'shorts' })).toContain('"transicion":"zoom"');
  } finally { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(d, { recursive: true, force: true }); }
});
