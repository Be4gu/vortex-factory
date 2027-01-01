// Fase R.3 (04/11/2026): los clips se pegan al vecino sin huecos ni solapes al arrastrarlos: imán a los bordes, fotogramas exactos,
// nada se pisa por accidente (se queda pegado) y siempre se pinta algún clip en la unión (ningún fotograma negro).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const FPS = 30;

/* A 0–4 s y B 6–10 s en la misma pista (rótulos), o con vídeo y audio vinculados */
async function montar(page, { zoom = 1, vinculado = false } = {}) {
  await abrirApp(page, 'motion');
  await page.evaluate(async ([vinculado]) => {
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults;
    await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 20, fps: 30 }, 'R3'); ed.T.setPlaying(false);
    const mk = (id, s, e, f = 0) => ({ ...ed.baseLayer(vinculado ? D.audio('fuente', 'f.mp4') : D.text(1)), id, name: id, start: s, end: e, from: f });
    if (vinculado) {
      ed.doc.media = [{ id: 'fuente', kind: 'audio', name: 'f.mp4', dur: 30 }];
      ed.doc.layers = [mk('A', 0, 4, 2), mk('B', 6, 10, 12), { ...mk('VA', 0, 4, 2), type: 'video', silent: true, w: 320, ph: .56, src: 'fuente' }, { ...mk('VB', 6, 10, 12), type: 'video', silent: true, w: 320, ph: .56, src: 'fuente' }];
      ed.doc.layers[0].link = 'ka'; ed.doc.layers[2].link = 'ka'; ed.doc.layers[1].link = 'kb'; ed.doc.layers[3].link = 'kb';
    } else ed.doc.layers = [mk('A', 0, 4), mk('B', 6, 10)];
    ed.timeline.build();
    const T = await import('/src/model/tracks.js');
    for (const k of ['video', 'audio']) { const t = T.tracksOf(ed.doc, k)[0]; if (t) ed.doc.layers.forEach(L => { if (T.kindOf(L) === k) L.track = t.id; }); }
    ed.history.reset(JSON.stringify(ed.doc)); ed.refresh(true); ed.timeline.build();
  }, [vinculado]);
  if (zoom !== 1) await page.evaluate(z => { const tl = window.__CS.MODS.motion.timeline; tl.setZoom(z, 0); }, zoom);
}
const pps = page => page.evaluate(() => { const tl = window.__CS.MODS.motion.timeline, r = tl.track.getBoundingClientRect(); return r.width / tl.span; });
const L = (page, id) => page.evaluate(id => { const o = window.__CS.MODS.motion.layer(id); return { s: o.start, e: o.end, f: o.from || 0 }; }, id);

/* agarra el clip `id` por el medio y lo lleva: primero a la derecha, luego a la izquierda hasta `dxFinal` px respecto de donde estaba */
async function arrastrar(page, id, dxFinal, { rodeo = 0, shift = false } = {}) {
  await page.locator(`.tlbar[data-id="${id}"] .tlname`).first().scrollIntoViewIfNeeded();
  const b = await page.locator(`.tlbar[data-id="${id}"] .tlname`).first().boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  if (shift) await page.keyboard.down('Shift');
  if (rodeo) await page.mouse.move(x + rodeo, y, { steps: 4 });
  await page.mouse.move(x + dxFinal, y, { steps: 6 });
  await page.mouse.up(); if (shift) await page.keyboard.up('Shift');
}
const enFotogramas = v => Math.abs(v * FPS - Math.round(v * FPS)) < 1e-6;

for (const zoom of [1, 2]) {
  test(`R.3 (zoom ${zoom}×): arrastrar B hacia A pasándose o quedándose corto de unos píxeles lo deja pegado, sin hueco ni solape`, async ({ page }) => {
    await montar(page, { zoom });
    const k = await pps(page);
    const A = await L(page, 'A');
    for (const px of [-5, -3, -1, 1, 3, 5]) { // píxeles de más (negativo: se pasa) o de menos (positivo: se queda corto) respecto del borde de A
      await page.evaluate(() => { const ed = window.__CS.MODS.motion; const B = ed.layer('B'); B.start = 6; B.end = 10; ed.commit(); ed.timeline.build(); });
      const B0 = await L(page, 'B');
      await arrastrar(page, 'B', -(B0.s - A.e) * k + px, { rodeo: 40 });
      const A1 = await L(page, 'A'), B1 = await L(page, 'B');
      expect(B1.s, `px ${px}: B empieza donde acaba A`).toBe(A1.e);
      expect(B1.e - B1.s).toBeCloseTo(4, 6); // no pierde ni gana duración
      expect(A1.s).toBe(0); expect(A1.e).toBe(4); // A no se ha tocado (no se sobrescribe)
      expect(enFotogramas(B1.s) && enFotogramas(B1.e)).toBe(true);
    }
  });
}

test('R.3: con Mayús el imán se apaga (movimiento libre, aunque siempre en fotogramas)', async ({ page }) => {
  await montar(page, { zoom: 2 });
  const k = await pps(page), A = await L(page, 'A'), B0 = await L(page, 'B');
  await arrastrar(page, 'B', -(B0.s - A.e) * k + 4, { shift: true }); // 4 px antes del borde de A
  const B1 = await L(page, 'B');
  expect(B1.s).toBeGreaterThan(A.e + 1e-6); // no se ha pegado
  expect(enFotogramas(B1.s) && enFotogramas(B1.e)).toBe(true);
});

test('R.3: soltar un clip solo un poco encima del vecino (menos de 0,3 s) lo deja pegado en lugar de pisarlo', async ({ page }) => {
  await montar(page, { zoom: 1 });
  const k = await pps(page), A = await L(page, 'A'), B0 = await L(page, 'B');
  // 0,25 s encima de A (unos 11 px: fuera del alcance del imán de 8 px, dentro del pegado al soltar)
  await arrastrar(page, 'B', -(B0.s - A.e + .25) * k);
  const A1 = await L(page, 'A'), B1 = await L(page, 'B');
  expect(A1.e).toBe(4); expect(B1.s).toBe(4); expect(B1.e).toBe(8);
});

test('R.3: soltar un clip claramente en mitad de otro mantiene lo de siempre (el de debajo se recorta)', async ({ page }) => {
  await montar(page, { zoom: 1 });
  const k = await pps(page), B0 = await L(page, 'B');
  await arrastrar(page, 'B', -(B0.s - 2) * k, { shift: true }); // B pasa a 2–6 sobre A (0–4)
  const r = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.map(o => [o.id, o.start, o.end]).sort());
  expect(r.find(x => x[0] === 'B').slice(1)).toEqual([2, 6]);
  const a = r.find(x => x[0] === 'A'); expect(a[2]).toBeLessThanOrEqual(2 + 1e-6); // A queda recortado hasta donde empieza B
});

test('R.3: un clip con su audio vinculado se mueve a la vez y los dos quedan pegados al vecino', async ({ page }) => {
  await montar(page, { zoom: 1, vinculado: true });
  const k = await pps(page), A = await L(page, 'VA'), B0 = await L(page, 'VB');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection(['VB']); ed.refresh(true); });
  await arrastrar(page, 'VB', -(B0.s - A.e) * k + 3, { rodeo: 30 });
  const VA = await L(page, 'VA'), VB = await L(page, 'VB'), AA = await L(page, 'A'), AB = await L(page, 'B');
  expect(VB.s).toBe(VA.e); expect(AB.s).toBe(AA.e); // los dos pares, pegados
  expect(AB.s).toBe(VB.s); expect(AB.e).toBe(VB.e); // y el audio con su vídeo
  expect(AB.f).toBe(12);
});

test('R.3: las posiciones se guardan en fotogramas exactos (nada de 3.0333 frente a 3.04)', async ({ page }) => {
  await montar(page, { zoom: 2 });
  const k = await pps(page);
  await arrastrar(page, 'B', -123.4 * 1, { shift: true });
  const B = await L(page, 'B');
  expect(enFotogramas(B.s) && enFotogramas(B.e)).toBe(true);
});

test('R.3: en la unión de dos clips seguidos siempre hay uno activo: ningún fotograma queda sin clip (negro)', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults, A = await import('/src/engine/assets.js');
    await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 20, fps: 30 }, 'R3 render'); ed.T.setPlaying(false);
    const mk = (id, s, e, color) => ({ ...ed.baseLayer(D.shape('rect', 1)), id, name: id, start: s, end: e, fill: color, w: 1920, h: 1080, x: 960, y: 540, opacity: 1, inAnim: 'none', outAnim: 'none' });
    ed.doc.layers = [mk('A', 0, 3.0333333333333333, '#ff0000'), mk('B', 3.0333333333333333, 6, '#00ff00')]; // la unión cae en un instante con decimales
    ed.refresh(true);
    const cv = ed.canvas, c = cv.getContext('2d', { willReadFrequently: true }), negros = [], fps = 30;
    for (let f = 80; f <= 100; f++) {
      ed.renderDoc(c, f / fps, false, ed.doc, { live: true });
      const p = c.getImageData(cv.width >> 1, cv.height >> 1, 1, 1).data;
      if (p[0] + p[1] + p[2] < 60) negros.push(f);
    }
    return { negros };
  });
  expect(r.negros).toEqual([]);
});

/* ---------- todo elemento de la línea de tiempo se imanta a los bordes de otros (de cualquier pista), al cabezal, a las marcas y al tramo I/O ---------- */
async function montarVariado(page) {
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults;
    await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 30, fps: 30 }, 'R3 variado'); ed.T.setPlaying(false);
    ed.doc.media = [{ id: 'fuente', kind: 'video', name: 'f.mp4', w: 320, h: 180, dur: 40 }];
    const base = (o, id, s, e) => Object.assign(ed.baseLayer(o), { id, name: id, start: s, end: e });
    ed.doc.layers = [
      { ...base(D.video('fuente', 'f.mp4', ed.DW, .5625), 'V', 2, 6), silent: true, from: 0 },                                   // el vídeo: 2–6 s
      base(D.subtitulos(ed.DW, ed.DH, [{ desde: 0, hasta: 2, texto: 'hola' }]), 'S', 12, 15),                                      // subtítulos
      base(D.image('', 400), 'I', 18, 21),                                                                                          // imagen
      base(D.audio('fuente', 'f.mp4'), 'A', 22, 26),                                                                                // audio
      base(D.shape('circle', 1), 'F', 8, 10), base(D.sticker(1), 'P', 24, 27),                                                       // forma y pegatina
    ];
    ed.timeline.build(); ed.history.reset(JSON.stringify(ed.doc)); ed.refresh(true); ed.timeline.build();
  });
}
const tiempos = (page, id) => page.evaluate(id => { const o = window.__CS.MODS.motion.layer(id); return { s: o.start, e: o.end }; }, id);

test('R.3: un subtítulo, una imagen y un audio se imantan al borde de un vídeo de otra pista (exacto, sin hueco ni solape)', async ({ page }) => {
  await montarVariado(page);
  const k = await pps(page), V = await tiempos(page, 'V');
  // S (12–15): su principio, 3 px antes del final del vídeo (6 s)
  let t = await tiempos(page, 'S'); await arrastrar(page, 'S', (V.e - t.s) * k - 3, { rodeo: 30 });
  expect((await tiempos(page, 'S')).s).toBe(V.e);
  // I (18–21): su final, 4 px después del principio de la forma F (8 s), que está en otra pista
  t = await tiempos(page, 'I'); await arrastrar(page, 'I', (8 - t.e) * k + 4);
  expect((await tiempos(page, 'I')).e).toBe(8);
  // A (22–26): su principio, 3 px antes del final del vídeo; las dos pistas son distintas (vídeo y audio) y el imán sigue valiendo
  t = await tiempos(page, 'A'); await arrastrar(page, 'A', (V.e - t.s) * k + 3, { rodeo: 30 });
  expect((await tiempos(page, 'A')).s).toBe(V.e);
  for (const id of ['S', 'I', 'A']) { const x = await tiempos(page, id); expect(enFotogramas(x.s) || enFotogramas(x.e)).toBe(true); }
});

test('R.3: forma y pegatina también se imantan, y al cabezal, a las marcas y al tramo I/O', async ({ page }) => {
  await montarVariado(page);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.doc.markers = [{ t: 17, name: 'm' }]; ed.T.range = { a: 9.5, b: 28 }; ed.T.t = 20.5; ed.timeline.build(); });
  const k = await pps(page);
  // forma F (8–10): su principio 3 px antes del final del vídeo (6)
  let t = await tiempos(page, 'F'); await arrastrar(page, 'F', (6 - t.s) * k - 3);
  expect((await tiempos(page, 'F')).s).toBe(6);
  // pegatina P (24–27): su final al tramo I/O (28), 3 px antes
  t = await tiempos(page, 'P'); await arrastrar(page, 'P', (28 - t.e) * k - 3);
  expect((await tiempos(page, 'P')).e).toBe(28);
  // imagen I (18–21): su principio a la marca (17), 3 px después
  t = await tiempos(page, 'I'); await arrastrar(page, 'I', (17 - t.s) * k + 3);
  expect((await tiempos(page, 'I')).s).toBe(17);
  // subtítulos S (12–15): su final al cabezal (20,5), 3 px antes
  t = await tiempos(page, 'S'); await arrastrar(page, 'S', (20.5 - t.e) * k - 3);
  expect((await tiempos(page, 'S')).e).toBeCloseTo(20.5, 9);
});

test('R.3: recortar el borde de cualquier elemento (texto, imagen, audio) también se imanta y cae en fotogramas', async ({ page }) => {
  await montarVariado(page);
  const k = await pps(page), V = await tiempos(page, 'V');
  for (const [id, borde, destino] of [['I', 'l', 15], ['I', 'r', 22]]) { // el principio de la imagen al final de los subtítulos (15 s) y su final al principio del audio (22 s)
    const t = await tiempos(page, id), x = borde === 'l' ? t.s : t.e;
    await arrastrar(page, `${id}`, 0, {}); // foco/selección
    const b = await page.locator(`.tlbar[data-id="${id}"] .grip.${borde}`).first().boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + (destino - x) * k + 3, b.y + b.height / 2, { steps: 6 }); await page.mouse.up();
    const r = await tiempos(page, id);
    expect(borde === 'l' ? r.s : r.e, `${id} ${borde}`).toBeCloseTo(destino, 9);
  }
});

test('R.3: arrastrar un fotograma clave se imanta a un borde de otro clip (o a la marca) y a fotogramas exactos', async ({ page }) => {
  await montarVariado(page);
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, K = await import('/src/engine/keys.js'), L = ed.layer('F');
    K.setKey(L, 'x', 8.5, 200); K.setKey(L, 'x', 9.5, 400);
    ed.setSelection(['F']); ed.refresh(true); ed.timeline.build();
  });
  const k = await pps(page);
  const clave = page.locator('.tlsub[data-sub="F"] .tlkey').first();
  await expect(clave).toBeVisible();
  const b = await clave.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + (6 - 8.5) * k + 3, b.y + b.height / 2, { steps: 6 }); await page.mouse.up(); // hacia el final del vídeo (6 s)
  const ts = await page.evaluate(async () => { const K = await import('/src/engine/keys.js'); return K.keyTimes(window.__CS.MODS.motion.layer('F'), ['x']); });
  expect(ts).toContain(6);
});
