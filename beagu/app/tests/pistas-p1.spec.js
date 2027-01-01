// Pistas P1: modelo (doc.tracks y layer.track), migración sin pérdidas, orden de dibujo por pista y applyEdits.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

const escenaAntigua = () => ({
  bg: 'solido', bgColor: '#12232B', dim: 0, dur: 6, fps: 30, file: '',
  layers: [
    { id: 'a', type: 'shape', shape: 'rect', x: 400, y: 400, w: 500, h: 400, fill: '#FF0000', start: 0, end: 6 },
    { id: 'b', type: 'shape', shape: 'circle', x: 520, y: 460, w: 420, h: 420, fill: '#00FF00', start: 0, end: 6 },
    { id: 'c', type: 'shape', shape: 'rect', x: 640, y: 520, w: 420, h: 300, fill: '#0000FF', start: 1, end: 5 },
    { id: 'au', type: 'audio', src: 'm-x', from: 0, start: 0, end: 4, vol: 1 },
  ],
});

async function pixeles(page, conPistas) {
  return page.evaluate(async conPistas => {
    const { renderScene } = window.__CS, ed = window.__CS.MODS.motion;
    const doc = JSON.parse(JSON.stringify(ed.doc));
    if (!conPistas) { delete doc.tracks; doc.layers.forEach(L => { delete L.track; }); }
    const cv = document.createElement('canvas'); cv.width = 480; cv.height = 270; const c = cv.getContext('2d'); c.scale(480 / 1920, 270 / 1080);
    renderScene(c, doc, { motion: true, DW: 1920, DH: 1080, t: 2.5 });
    return cv.toDataURL();
  }, conPistas);
}

test('migración: una escena sin pistas recibe una por capa en su orden de dibujo y se ve igual', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async esc => {
    const ed = window.__CS.MODS.motion;
    await ed.newProject(esc, 'Antigua'); ed.T.setPlaying(false); ed.T.t = 2.5;
    const d = ed.doc, tr = id => d.tracks.find(t => t.id === d.layers.find(l => l.id === id).track);
    return { tracks: d.tracks.map(t => [t.kind, t.name]), a: tr('a').name, b: tr('b').name, c: tr('c').name, au: tr('au').name, extra: Object.keys(d.layers[0]).includes('track') };
  }, escenaAntigua());
  expect(r.tracks).toEqual([['video', 'V1'], ['video', 'V2'], ['video', 'V3'], ['audio', 'A1']]);
  expect([r.a, r.b, r.c, r.au]).toEqual(['V1', 'V2', 'V3', 'A1']);
  expect(r.extra).toBe(true);
  // el render con pistas es idéntico al de la lista sin pistas
  expect(await pixeles(page, true)).toBe(await pixeles(page, false));
  // el orden de dibujo es el de las pistas: intercambiar dos pistas cambia lo que se ve
  const antes = await pixeles(page, true);
  await page.evaluate(() => { const d = window.__CS.MODS.motion.doc, a = d.layers.find(l => l.id === 'a'), b = d.layers.find(l => l.id === 'b'); [a.track, b.track] = [b.track, a.track]; });
  expect(await pixeles(page, true)).not.toBe(antes);
});

test('normalizeScene da pistas a las escenas de fuera y applyEdits conserva y acepta track', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { normalizeScene } = window.__CS, { applyEdits } = await import('/src/model/scene.js');
    const e = normalizeScene({ dur: 5, layers: [{ type: 'text', text: 'Hola', start: 0, end: 3 }, { type: 'shape', shape: 'rect', start: 1, end: 4 }] }, 'motion');
    const t0 = e.layers.map(l => e.tracks.find(t => t.id === l.track).name);
    const a = applyEdits(e, { capas: [{ capa: 0, start: 2 }], nuevas: [{ type: 'text', text: 'Nueva', start: 0, end: 2 }] }, 'motion').doc;
    const mismas = e.layers.every((l, i) => a.layers[i].track === l.track);
    const b = applyEdits(e, { nuevas: [{ type: 'text', text: 'En V1', start: 3.5, end: 5, track: e.tracks[0].id }] }, 'motion').doc;
    // una escena antigua (sin pistas) también se migra al editarla
    const vieja = JSON.parse(JSON.stringify(e)); delete vieja.tracks; vieja.layers.forEach(l => delete l.track);
    const c = applyEdits(vieja, { capas: [{ capa: 1, start: 2 }] }, 'motion').doc;
    return { t0, n: a.tracks.length, mismas, nueva: a.tracks.find(t => t.id === a.layers[2].track).name, enV1: b.layers[2].track === e.tracks[0].id, viejas: c.tracks.length };
  });
  expect(r.t0).toEqual(['V1', 'V2']);
  expect(r.mismas).toBe(true); expect(r.n).toBe(3); expect(r.nueva).toBe('V3'); expect(r.enV1).toBe(true); expect(r.viejas).toBe(2);
});

test('sobrescribir: recorta, parte en dos o quita lo de debajo; el vídeo conserva su sitio en el archivo', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const T = await import('/src/model/tracks.js');
    const mk = () => ({ layers: [
      { id: 'x', type: 'video', src: 'm', start: 0, end: 10, from: 0, track: 't', link: 'k', group: 'g' },
      { id: 'y', type: 'text', start: 10, end: 12, track: 't' }, { id: 'z', type: 'text', start: 12, end: 20, track: 't' }, { id: 'o', type: 'text', start: 0, end: 20, track: 'otra' }],
      tracks: [{ id: 't', kind: 'video', name: 'V1' }, { id: 'otra', kind: 'video', name: 'V2' }] });
    const d = mk(); const n = T.overwriteSpan(d, 't', 4, 11, ['nuevo']);
    const sorted = d.layers.filter(l => l.track === 't').sort((a, b) => a.start - b.start).map(l => [l.id, l.start, l.end, l.from ?? null, l.link ?? null, l.group ?? null]);
    const otra = d.layers.find(l => l.id === 'o'); const d2 = mk(); T.overwriteSpan(d2, 't', 0, 13, []);
    const d3 = mk(); T.overwriteSpan(d3, 't', 6, 8, []); const x3 = d3.layers.filter(l => l.track === 't' && l.type === 'video').sort((a, b) => a.start - b.start).map(l => [l.start, l.end, l.from, l.link ?? null]);
    return { n, sorted, otra: [otra.start, otra.end], quedan2: d2.layers.filter(l => l.track === 't').map(l => [l.id, l.start, l.end]), x3 };
  });
  expect(r.n).toBe(2);
  expect(r.sorted).toEqual([['x', 0, 4, 0, 'k', 'g'], ['y', 11, 12, null, null, null], ['z', 12, 20, null, null, null]]);
  expect(r.otra).toEqual([0, 20]);
  expect(r.quedan2).toEqual([['z', 13, 20]]);
  // partir en dos: la segunda mitad sigue en el mismo punto del archivo (from) y pierde el vínculo
  expect(r.x3).toEqual([[0, 6, 0, 'k'], [8, 10, 8, null]]);
});

test('insertar: un gráfico va encima del vídeo; un vídeo con audio, a las pistas libres más bajas', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', dur: 10 }, 'Insertar'); ed.T.setPlaying(false); ed.T.t = 0;
    const T = await import('/src/model/tracks.js'), d = ed.doc;
    const vid = (id, s, e) => ({ id, type: 'video', src: 'm', start: s, end: e, from: 0, x: 960, y: 540, w: 1920, rot: 0, opacity: 1 });
    const aud = (id, s, e) => ({ id, type: 'audio', src: 'm', start: s, end: e, from: 0 });
    const txt = (id, s, e) => ({ id, type: 'text', text: id, start: s, end: e, x: 0, y: 0 });
    const name = id => d.tracks.find(t => t.id === d.layers.find(l => l.id === id).track).name;
    T.placeLayer(d, vid('v1', 0, 6), { mate: aud('a1', 0, 6) });
    T.placeLayer(d, txt('t1', 1, 4));   // encima del vídeo: V2
    T.placeLayer(d, txt('t2', 2, 5));   // se solapa con t1: V3
    T.placeLayer(d, txt('t3', 7, 9));   // ya no hay vídeo en ese tramo: V1 está libre
    const antes = { v1: name('v1'), a1: name('a1'), t1: name('t1'), t2: name('t2'), t3: name('t3') };
    T.placeLayer(d, vid('v2', 3, 8), { mate: aud('a2', 3, 8) }); // V1 y A1 ocupados en ese tramo: el vídeo va a una pista nueva debajo de todo y su audio a A2
    return { antes, v2: name('v2'), a2: name('a2'), v1: name('v1'), t1: name('t1'), t3: name('t3') };
  });
  expect(r.antes).toEqual({ v1: 'V1', a1: 'A1', t1: 'V2', t2: 'V3', t3: 'V1' });
  expect([r.v2, r.v1, r.t1, r.t3]).toEqual(['V1', 'V2', 'V3', 'V2']); // lo de antes sube un puesto: se ve igual
  expect(r.a2).toBe('A2'); // el audio, en la pista A libre más baja (sin dejar pistas vacías)
});
