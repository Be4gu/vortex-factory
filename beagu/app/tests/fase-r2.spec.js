// Fase R.2 (04/11/2026): «Ver lo cortado» (V), estilo DaVinci: el material del original fuera de los bordes de cada clip, rayado y con su onda; lo que se
// quitó entre dos cortes seguidos; recuperar material arrastrando un borde; Ripple; y roll (Alt + arrastrar la unión).
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

/* un vídeo de 30 s en tres cortes seguidos (cada uno con su audio vinculado en la pista A):
   a 0-4 s del original 2-6 · b 4-8 del 10-14 (se quitaron 4 s) · c 8-11 del 14-17 (corte limpio: no se quitó nada) */
async function montar(page, { huecos = false } = {}) {
  await abrirApp(page, 'motion');
  await page.evaluate(async huecos => {
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults;
    await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 20 }, 'R2'); ed.T.setPlaying(false);
    ed.doc.media = [{ id: 'fuente', kind: 'video', name: 'fuente.mp4', w: 320, h: 180, dur: 30 }];
    const mk = (id, start, end, from, tipo) => ({ ...ed.baseLayer(tipo === 'audio' ? D.audio('fuente', 'fuente.mp4') : D.video('fuente', 'fuente.mp4', ed.DW, 9 / 16)), id, name: id, start, end, from, ...(tipo === 'audio' ? {} : { silent: true }), link: 'k' + id[0] });
    const o = huecos ? [[2, 4, 5], [8, 10, 12], [14, 16, 20]] : [[0, 4, 2], [4, 8, 10], [8, 11, 14]];
    ed.doc.layers = [...o.map(([s, e, f], i) => mk('v' + 'abc'[i], s, e, f, 'video')), ...o.map(([s, e, f], i) => mk('a' + 'abc'[i], s, e, f, 'audio'))];
    ed.doc.layers.forEach((L, i) => { L.link = 'k' + 'abc'[i % 3]; });
    ed.timeline.build(); // reparte las pistas; los cortes de un mismo bruto van todos en la misma (como los que hace el conector)
    const T = await import('/src/model/tracks.js'), vt = T.tracksOf(ed.doc, 'video')[0].id, at = T.tracksOf(ed.doc, 'audio')[0].id;
    ed.doc.layers.forEach(L => { L.track = L.type === 'video' ? vt : at; });
    ed.history.reset(JSON.stringify(ed.doc)); ed.refresh(true); ed.timeline.build();
  }, huecos);
}
const px = page => page.evaluate(() => { const tl = window.__CS.MODS.motion.timeline, r = tl.track.getBoundingClientRect(); return r.width / tl.span; });
const datos = (page, id) => page.evaluate(id => { const L = window.__CS.MODS.motion.layer(id); return { s: +L.start.toFixed(3), e: +L.end.toFixed(3), f: +(L.from || 0).toFixed(3) }; }, id);
async function arrastrar(page, selector, dx, { alt = false, shift = true } = {}) {
  const b = await page.locator(selector).first().boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(x, y); await page.mouse.down();
  if (shift) await page.keyboard.down('Shift'); // sin imán (Mayús se pulsa después de agarrar: con Mayús al pulsar solo se suma a la selección)
  await page.mouse.move(x + dx / 2, y, { steps: 3 }); await page.mouse.move(x + dx, y, { steps: 3 }); await page.mouse.up();
  if (shift) await page.keyboard.up('Shift'); if (alt) await page.keyboard.up('Alt');
}

test('R.2: la tecla V enseña lo cortado y lo que se quitó entre cortes; otra vez V lo quita', async ({ page }) => {
  await montar(page);
  await expect(page.locator('.tlghost')).toHaveCount(0);
  await page.locator('.tlbar').first().click(); // foco fuera de los campos
  await page.keyboard.press('v');
  await expect(page.locator('.tlghost.mid')).toHaveCount(2); // a|b (uno por pista: vídeo y audio); b|c no quitó nada
  const cortes = await page.locator('.tlghost.mid').evaluateAll(es => es.map(e => [e.getAttribute('data-cut'), e.querySelector('.tlcut').textContent]));
  expect(cortes.every(([v, t]) => v === '4.00' && t === '✂ 4s')).toBe(true); // exactamente lo que se quitó: 10 − (2 + 4)
  await expect(page.getByRole('button', { name: 'Ver lo cortado' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('v');
  await expect(page.locator('.tlghost')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ver lo cortado' })).toHaveAttribute('aria-pressed', 'false');
});

test('R.2/R.4: clips separados: cada uno enseña, a sus lados, hasta 10 s del original sin usar, en bloques que no pisan nada', async ({ page }) => {
  await montar(page, { huecos: true });
  await page.getByRole('button', { name: 'Ver lo cortado' }).click();
  const g = await page.evaluate(() => {
    const tl = window.__CS.MODS.motion.timeline, f = id => [...document.querySelectorAll(`.tlrow.tk-video .tlghost[data-ghost="${id}"]`)].map(e => ({ tipo: [...e.classList].find(c => ['pre', 'mid', 'post'].includes(c)), w: +(parseFloat(e.style.width) / 100 * tl.span).toFixed(2) }));
    return { va: f('va'), vb: f('vb'), vc: f('vc') };
  });
  // va (2–4, del 5): 5 s antes sin usar y, después, 30 − (5 + 2) = 23 s → tope de 10 s
  expect(g.va).toEqual([{ tipo: 'pre', w: 5 }, { tipo: 'post', w: 10 }]);
  // vb (8–10, del 12): 12 s antes → 10 s; 30 − 14 = 16 s después → 10 s
  expect(g.vb).toEqual([{ tipo: 'pre', w: 10 }, { tipo: 'post', w: 10 }]);
});

test('R.2: arrastrar un borde hacia lo rayado recupera material; lo vinculado va con él', async ({ page }) => {
  await montar(page, { huecos: true });
  await page.getByRole('button', { name: 'Ver lo cortado' }).click();
  await page.evaluate(() => window.__CS.MODS.motion.timeline.setZoom(3, 0)); // con tantos bloques los clips quedan estrechos: se acerca para poder agarrar sus bordes
  const pps = await px(page);
  const antes = await datos(page, 'va');
  await arrastrar(page, '.tlbar[data-id="va"] .grip.r', pps * 1.5); // hacia lo rayado de la derecha
  const des = await datos(page, 'va');
  expect(des.e - antes.e).toBeCloseTo(1.5, 1); expect(des.f).toBeCloseTo(antes.f, 3); expect(des.s).toBeCloseTo(antes.s, 3);
  const au = await datos(page, 'aa'); expect(au.e).toBeCloseTo(des.e, 2); // el audio vinculado, igual
  // el borde de la izquierda: recupera material de ANTES (el archivo retrocede lo mismo que el clip)
  const a2 = await datos(page, 'va');
  await arrastrar(page, '.tlbar[data-id="va"] .grip.l', -pps * 1);
  const d2 = await datos(page, 'va');
  expect(a2.f - d2.f).toBeCloseTo(1, 1);  // recupera 1 s de ANTES (el archivo retrocede)
  expect(d2.s).toBeCloseTo(a2.s, 3);       // en «Ver lo cortado» la cabeza no se mueve: el clip crece hacia la derecha y empuja a los de detrás
  expect((d2.e - d2.s) - (a2.e - a2.s), JSON.stringify([a2, d2])).toBeCloseTo(1, 1);
  expect((await datos(page, 'aa')).f).toBeCloseTo(d2.f, 2);
});

test('R.2: con Ripple, alargar un clip por un borde empuja a los de detrás; sin Ripple se quedan donde estaban', async ({ page }) => {
  await montar(page);
  const pps = await px(page);
  const c0 = await datos(page, 'vc');
  await page.getByRole('button', { name: 'Ripple' }).click();
  await arrastrar(page, '.tlbar[data-id="vb"] .grip.r', pps * 1);
  const b = await datos(page, 'vb'), c = await datos(page, 'vc'), ac = await datos(page, 'ac');
  expect(b.e - 8).toBeCloseTo(1, 1);
  expect(c.s - c0.s).toBeCloseTo(b.e - 8, 2); expect(c.e - c0.e).toBeCloseTo(b.e - 8, 2); // el siguiente se desplaza lo mismo (nada se pisa)
  expect(ac.s).toBeCloseTo(c.s, 2); // y su audio también
  expect(c.f).toBeCloseTo(c0.f, 3);  // su contenido no cambia
});

test('R.2: roll: Alt + arrastrar la unión mueve el corte de los dos clips (y de su audio) sin cambiar la duración total', async ({ page }) => {
  await montar(page);
  const pps = await px(page);
  const a0 = await datos(page, 'va'), b0 = await datos(page, 'vb');
  await arrastrar(page, '.tlbar[data-id="va"] .grip.r', pps * 0.5, { alt: true });
  const a = await datos(page, 'va'), b = await datos(page, 'vb'), aa = await datos(page, 'aa'), ab = await datos(page, 'ab');
  const dt = a.e - a0.e;
  expect(Math.abs(dt)).toBeGreaterThan(0.3);
  expect(b.s - b0.s).toBeCloseTo(dt, 3); expect(b.f - b0.f).toBeCloseTo(dt, 3); expect(b.e).toBeCloseTo(b0.e, 3); // b empieza más tarde y su archivo avanza lo mismo
  expect(a.s).toBeCloseTo(a0.s, 3); expect(a.f).toBeCloseTo(a0.f, 3);
  expect(aa.e).toBeCloseTo(a.e, 2); expect(ab.s).toBeCloseTo(b.s, 2); expect(ab.f).toBeCloseTo(b.f, 2); // lo vinculado, igual
  expect(b.e - a.s).toBeCloseTo(b0.e - a0.s, 3); // la duración total de los dos no cambia
  // lo que se ve de cada clip no se mueve: en la unión el original sigue siendo continuo
  expect((b.f) - (a.f + (a.e - a.s))).toBeCloseTo(b0.f - (a0.f + (a0.e - a0.s)), 3);
});

test('R.2: tras editar los cortes, la reproducción sigue precargando el siguiente corte (P.0)', async ({ page }) => {
  await montar(page);
  const pps = await px(page);
  await arrastrar(page, '.tlbar[data-id="va"] .grip.r', pps * 0.5, { alt: true });
  const r = await page.evaluate(async () => {
    const M = await import('/src/services/media.js'), A = await import('/src/engine/assets.js'), ed = window.__CS.MODS.motion;
    M.URLS.set('fuente', 'about:blank');
    const b = ed.layer('vb'), t = b.start - .6;
    M.syncVideos(ed.doc, b.start - 2, false, 1); const lejos = A.VID.has('vb');
    M.syncVideos(ed.doc, t, false, 1); const cerca = A.VID.has('vb');
    return { lejos, cerca, src: A.VID.get('vb') && A.VID.get('vb').dataset.src };
  });
  expect(r.lejos).toBe(false); expect(r.cerca).toBe(true); expect(r.src).toBe('fuente');
});
