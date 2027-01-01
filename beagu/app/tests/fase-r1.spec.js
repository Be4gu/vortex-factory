// Fase R.1 (04/11/2026): línea de tiempo sin techo. Un elemento nuevo dura lo que le toca (no hasta el final de la animación), la duración
// crece sola (modo automático) y el cabezal y los soltados pueden ir al espacio libre tras el final.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const nueva = (page, dur = 20) => page.evaluate(async dur => {
  const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur }, 'R1'); ed.T.setPlaying(false); ed.doc.layers = []; ed.commit();
}, dur);

test('R.1: un elemento nuevo dura lo que le toca por su tipo, empezando en el cabezal', async ({ page }) => {
  await abrirApp(page, 'motion'); await nueva(page, 20);
  const r = await page.evaluate(async () => {
    const { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js');
    const ed = window.__CS.MODS.motion, out = {};
    ed.T.t = 4; ed.addText(); out.texto = ed.selected();
    ed.T.t = 6; ed.addSticker({ icon: 'corazon' }); out.sticker = ed.selected();
    ed.T.t = 8; ed.addSmart('subtitulos'); out.subs = ed.selected();
    ed.T.t = 10; ed.addQuick(QUICK_ELEMENTS.find(x => x.name === 'Suscríbete')); out.card = ed.selected();
    return Object.fromEntries(Object.entries(out).map(([k, L]) => [k, [L.start, L.end]]));
  });
  expect(r.texto).toEqual([4, 7]); expect(r.sticker).toEqual([6, 9]); expect(r.subs).toEqual([8, 11]);
  expect(r.card[1] - r.card[0]).toBeCloseTo(5, 1); // Suscríbete: su propia animación (≈ 5 s)
});

test('R.1: la duración crece sola, solo se acorta al quitar capas y se queda quieta si se fija a mano', async ({ page }) => {
  await abrirApp(page, 'motion'); await nueva(page, 20);
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, d = ed.doc, o = {};
    ed.T.t = 18; ed.addText(); o.crece = d.dur;                    // 18 + 3 = 21
    ed.T.t = 2; ed.addText(); o.noEncoge = d.dur;                  // otra capa al principio no la cambia
    ed.removeSel(); o.alQuitarLaPrimera = d.dur;                   // quita la de 2 s: sigue la última (21)
    ed.selectOnly ? ed.selectOnly(d.layers[0].id) : (ed.sel = d.layers[0].id); ed.removeSel(); o.sinCapas = d.dur; // quita la de 18 s: no queda nada, no baja de lo que había
    ed.T.t = 5; ed.addText(); ed.T.t = 30; ed.addText(); o.hasta33 = d.dur;
    ed.removeSel(); o.trasQuitarLaUltima = d.dur;                  // automática: se acorta a 8 s
    d.durFija = true; ed.T.t = 40; ed.addText(); o.fija = d.dur;   // fija: crece (nunca se corta contenido) pero no se acorta
    ed.removeSel(); o.fijaTrasQuitar = d.dur; o.durFija = d.durFija;
    return o;
  });
  expect(r.crece).toBe(21); expect(r.noEncoge).toBe(21); expect(r.alQuitarLaPrimera).toBe(21);
  expect(r.hasta33).toBe(33); expect(r.trasQuitarLaUltima).toBe(8);
  expect(r.fija).toBe(43); expect(r.fijaTrasQuitar).toBe(43); expect(r.durFija).toBe(true);
});

test('R.1: «Automática» en el inspector: al escribir la duración se fija y al marcarla vuelve a seguir al último clip', async ({ page }) => {
  await abrirApp(page, 'motion'); await nueva(page, 60);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.T.t = 5; ed.addText(); ed.sel = null; ed.refresh(true); });
  const auto = page.getByRole('checkbox', { name: 'Duración automática' });
  await expect(auto).toBeChecked();
  const campo = page.getByRole('spinbutton', { name: 'Duración total' });
  await campo.press('Control+a'); await page.keyboard.type('30'); await page.keyboard.press('Enter');
  await expect(auto).not.toBeChecked();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBe(30);
  await auto.check(); // vuelve a seguir al contenido: acaba donde acaba el texto (5 + 3 s)
  await expect.poll(() => page.evaluate(() => window.__CS.MODS.motion.doc.durFija)).toBeUndefined();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBeGreaterThanOrEqual(30); // crecer, nunca cortar: lo de más allá solo se acorta al quitar capas
});

test('R.1: una transcripción puesta con el cabezal a mitad conserva todas sus frases (la escena crece)', async ({ page }) => {
  await abrirApp(page, 'motion'); await nueva(page, 120);
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, d = ed.doc;
    const frases = Array.from({ length: 30 }, (_, i) => ({ desde: i * 3, hasta: i * 3 + 2.5, texto: 'frase ' + i, palabras: [{ texto: 'frase', desde: i * 3, hasta: i * 3 + 1 }, { texto: String(i), desde: i * 3 + 1, hasta: i * 3 + 2.5 }] }));
    const L = ed.putSubtitles({ id: 'm', name: 'toma' }, frases, [], { at: 100, from: 0, hasta: 90, how: 'prueba' });
    return { cues: L.cues.length, start: L.start, end: L.end, dur: d.dur, recortado: false };
  });
  expect(r.cues).toBe(30);               // ninguna frase se pierde aunque pasen de los 120 s
  expect(r.start).toBe(100); expect(r.end).toBeGreaterThan(187);
  expect(r.dur).toBeGreaterThanOrEqual(r.end - .001);
});

test('R.1: el cabezal y lo que se suelta pueden ir al espacio libre tras el final', async ({ page }) => {
  await abrirApp(page, 'motion'); await nueva(page, 10);
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, d = ed.doc;
    ed.seek(d.dur + 3); const t = ed.T.t;
    ed.addText(); const L = ed.selected();
    return { t, start: L.start, end: L.end, dur: d.dur };
  });
  expect(r.t).toBe(13);                       // más allá de los 10 s (el espacio libre es el 15 % o 5 s)
  expect(r.start).toBe(13); expect(r.end).toBe(16); expect(r.dur).toBe(16);
});

test('R.1: la exportación sin rango acaba donde acaba el contenido (automática) o en la duración fijada', async ({ page }) => {
  await abrirApp(page, 'motion'); await nueva(page, 60);
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion; ed.T.t = 4; ed.addText();
    const a = ed.exportEnd(JSON.parse(JSON.stringify(ed.doc)));
    const d2 = JSON.parse(JSON.stringify(ed.doc)); d2.durFija = true;
    return { auto: a, fija: ed.exportEnd(d2), dur: ed.doc.dur };
  });
  expect(r.auto).toBe(7); expect(r.fija).toBe(60); expect(r.dur).toBe(60);
});

test('R.1: con una duración de horas la línea de tiempo se construye rápido', async ({ page }) => {
  await abrirApp(page, 'motion'); await nueva(page, 60);
  const r = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, d = ed.doc, D = window.__CS.editorDefaults;
    d.dur = 14400; d.durFija = true;
    d.layers = Array.from({ length: 300 }, (_, i) => { const L = ed.baseLayer(D.text(1.5)); L.id = 'p' + i; L.start = i * 45; L.end = i * 45 + 40; L.name = 'T' + i; return L; });
    const t0 = performance.now(); for (let i = 0; i < 5; i++) ed.timeline.build(); const ms = (performance.now() - t0) / 5;
    return { ms: Math.round(ms), barras: document.querySelectorAll('.tlbar').length, marcas: document.querySelectorAll('.tlruler span').length };
  });
  console.log('R1 perf 4 h', JSON.stringify(r));
  expect(r.barras).toBeGreaterThan(100); expect(r.ms).toBeLessThan(1500); expect(r.marcas).toBeLessThan(600);
});
