// Fase R.4 (04/11/2026): «Ver lo cortado» intercalado: lo quitado entre dos cortes seguidos del mismo archivo sale como su propio bloque rayado entre los
// clips (sin pisar nada), todas las pistas abren el mismo ancho, y la regla y el cabezal siguen en tiempo de secuencia. Solo es la vista.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

/* tres cortes de un mismo archivo, cada uno con su audio vinculado: a 0–4 (del original 2–6) · b 4–8 (del 10–14: se quitaron 4 s) · c 8–11 (del 14–17: limpio) */
async function montar(page, { durMedio = 30, fromB = 10 } = {}) {
  await abrirApp(page, 'motion');
  await page.evaluate(async ([durMedio, fromB]) => {
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults;
    await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 20, fps: 30 }, 'R4'); ed.T.setPlaying(false);
    ed.doc.media = [{ id: 'fuente', kind: 'video', name: 'fuente.mp4', w: 320, h: 180, dur: durMedio }];
    const mk = (id, start, end, from, tipo, link) => ({ ...ed.baseLayer(tipo === 'audio' ? D.audio('fuente', 'f.mp4') : D.video('fuente', 'f.mp4', ed.DW, 9 / 16)), id, name: id, start, end, from, link, ...(tipo === 'audio' ? {} : { silent: true }) });
    const o = [[0, 4, 2], [4, 8, fromB], [8, 11, fromB + 4]];
    ed.doc.layers = [...o.map(([s, e, f], i) => mk('v' + 'abc'[i], s, e, f, 'video', 'k' + i)), ...o.map(([s, e, f], i) => mk('a' + 'abc'[i], s, e, f, 'audio', 'k' + i))];
    ed.timeline.build();
    const T = await import('/src/model/tracks.js'), vt = T.tracksOf(ed.doc, 'video')[0].id, at = T.tracksOf(ed.doc, 'audio')[0].id;
    ed.doc.layers.forEach(L => { L.track = L.type === 'video' ? vt : at; });
    ed.history.reset(JSON.stringify(ed.doc)); ed.refresh(true); ed.timeline.build();
  }, [durMedio, fromB]);
}
const pantalla = page => page.evaluate(() => { const tl = window.__CS.MODS.motion.timeline, r = tl.track.getBoundingClientRect(); return { pps: r.width / tl.span, span: tl.span, spanSeq: tl.spanSeq }; });
const caja = e => ({ x0: e.x, x1: e.x + e.width });
const solapan = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1.5;
const datos = (page, id) => page.evaluate(id => { const L = window.__CS.MODS.motion.layer(id); return { s: +L.start.toFixed(3), e: +L.end.toFixed(3), f: +(L.from || 0).toFixed(3) }; }, id);
const verCortado = page => page.getByRole('button', { name: 'Ver lo cortado' }).click();

test('R.4: lo quitado sale intercalado entre los clips, sin pisar ninguno, con el ancho proporcional a lo quitado y 10 s como mucho por los lados', async ({ page }) => {
  await montar(page);
  await verCortado(page);
  const bloques = await page.locator('.tlrow.tk-video .tlghost').evaluateAll(es => es.map(e => ({ tipo: [...e.classList].find(c => ['pre', 'mid', 'post'].includes(c)), w: e.getBoundingClientRect().width, x: e.getBoundingClientRect().x, txt: e.querySelector('.tlcut').textContent })));
  expect(bloques.map(b => b.tipo).sort()).toEqual(['mid', 'post', 'pre']); // antes del primero (2 s), entre a y b (4 s), después del último (13 s → 10 s)
  const [pre, mid, post] = ['pre', 'mid', 'post'].map(t => bloques.find(b => b.tipo === t));
  expect(mid.w / pre.w).toBeCloseTo(4 / 2, 1);   // ancho proporcional a lo quitado
  expect(post.w / mid.w).toBeCloseTo(10 / 4, 1);  // y lo de fuera, tope de 10 s (había 13)
  expect(mid.txt).toBe('✂ 4s');
  // ningún bloque pisa un clip de su fila, ni entre ellos
  const clips = await page.locator('.tlrow.tk-video .tlbar').evaluateAll(es => es.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, width: r.width }; }));
  for (const b of bloques) for (const c of clips) expect(solapan(caja({ x: b.x, width: b.w }), caja(c)), `${b.tipo} pisa un clip`).toBe(false);
  expect(solapan(caja({ x: pre.x, width: pre.w }), caja({ x: mid.x, width: mid.w }))).toBe(false);
  // el montaje no ha cambiado: solo es la vista
  expect(await datos(page, 'va')).toEqual({ s: 0, e: 4, f: 2 }); expect(await datos(page, 'vb')).toEqual({ s: 4, e: 8, f: 10 }); expect(await datos(page, 'vc')).toEqual({ s: 8, e: 11, f: 14 });
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBe(20);
});

test('R.4: las demás pistas abren el mismo ancho (columna apagada), la regla marca lo intercalado y el cabezal sigue en tiempo de secuencia', async ({ page }) => {
  await montar(page);
  await verCortado(page);
  const r = await page.evaluate(() => {
    const tl = window.__CS.MODS.motion.timeline, ed = window.__CS.MODS.motion;
    const cols = [...document.querySelectorAll('.tlgapcol')].map(e => parseFloat(e.style.width) / 100 * tl.span);
    const audio = [...document.querySelectorAll('.tlrow.tk-audio .tlghost')].map(e => parseFloat(e.style.width) / 100 * tl.span);
    ed.T.t = 5; tl.updatePlayhead();
    const head = parseFloat(tl.head.style.left) / 100 * tl.span;
    return { cols: cols.map(v => +v.toFixed(2)), audio: audio.map(v => +v.toFixed(2)), regla: document.querySelectorAll('.tlrgap').length, total: tl.vista.total, head: +head.toFixed(2), enBloque: tl.seqAt(tl.disp(4, 'e') + 1) };
  });
  expect(r.cols).toEqual([2, 4, 10]); expect(r.audio).toEqual([2, 4, 10]); // la pista de audio (vinculada) tiene los mismos bloques
  expect(r.regla).toBe(3); expect(r.total).toBe(16);
  expect(r.head).toBeCloseTo(5 + 2 + 4, 2); // t = 5 s de secuencia: tras el bloque de 2 s del principio y el de 4 s entre a y b
  expect(r.enBloque).toBe(4); // un clic en la regla dentro de un bloque cae en el punto de unión de la secuencia
});

test('R.4: arrastrar el borde de un clip hacia el bloque recupera material: el bloque se encoge y el final de la secuencia se mueve', async ({ page }) => {
  await montar(page);
  await verCortado(page);
  const { pps } = await pantalla(page);
  const b = await page.locator('.tlbar[data-id="va"] .grip.r').first().boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.keyboard.down('Shift'); // sin imán
  await page.mouse.move(b.x + b.width / 2 + pps * .75, b.y + b.height / 2, { steps: 4 }); await page.mouse.move(b.x + b.width / 2 + pps * 1.5, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up(); await page.keyboard.up('Shift');
  const a = await datos(page, 'va'), bb = await datos(page, 'vb'), c = await datos(page, 'vc'), au = await datos(page, 'aa');
  expect(a.e - 4).toBeCloseTo(1.5, 1);             // el clip recupera 1,5 s del original…
  expect(bb.s - 4).toBeCloseTo(a.e - 4, 2);        // …y los de detrás se desplazan lo mismo
  expect(c.e - 11).toBeCloseTo(a.e - 4, 2);        // el final de la secuencia se mueve
  expect(bb.f).toBeCloseTo(10, 3);                  // lo de b no cambia
  expect(au.e).toBeCloseTo(a.e, 2);                // el audio vinculado, igual
  const mid = await page.locator('.tlrow.tk-video .tlghost.mid .tlcut').textContent();
  expect(mid).toBe('✂ 2,5s');                       // 4 − 1,5: el bloque se ha encogido
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBeGreaterThanOrEqual(12.4);
});

test('R.4: un hueco largo (más de 10 s) sale recogido a 10 s con su etiqueta «⋯ m:ss quitados»', async ({ page }) => {
  await montar(page, { durMedio: 900, fromB: 400 });
  await verCortado(page);
  const r = await page.evaluate(() => { const tl = window.__CS.MODS.motion.timeline; const e = document.querySelector('.tlrow.tk-video .tlghost.mid'); return { w: +(parseFloat(e.style.width) / 100 * tl.span).toFixed(2), txt: e.querySelector('.tlcut').textContent }; });
  expect(r.w).toBe(10);
  expect(r.txt).toBe('⋯ 6:34 quitados'); // 400 − (2 + 4) = 394 s
});

test('R.4: con V otra vez, la línea de tiempo vuelve a ser exactamente la de antes', async ({ page }) => {
  await montar(page);
  const foto = () => page.evaluate(() => { const tl = window.__CS.MODS.motion.timeline; return { span: tl.span, barras: [...document.querySelectorAll('.tlbar')].map(e => [e.dataset.id, e.style.left, e.style.width]), ghosts: document.querySelectorAll('.tlghost, .tlgapcol, .tlrgap').length }; });
  const antes = await foto();
  await verCortado(page);
  const con = await foto();
  expect(con.ghosts).toBeGreaterThan(0); expect(con.span).toBeGreaterThan(antes.span);
  await verCortado(page);
  expect(await foto()).toEqual(antes);
});
