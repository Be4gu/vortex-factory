// Mejoras de Ana, tarea 9: la forma de onda se dibuja a la resolución real de la pantalla (devicePixelRatio), con el mínimo y el
// máximo de cada columna de píxeles calculados para el zoom actual: bordes nítidos de 1 px físico, sin estirar ninguna imagen.
// El sonido se genera por código (un AudioBuffer en memoria): no hay archivos de prueba.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

/* 10 s de lienzo; una capa de audio de 4 s con un tono en el segundo 0–1 y, en el segundo 2,000, un estallido de 10 ms (cuadrada ±0,8) */
async function preparar(page) {
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Prueba'); ed.T.setPlaying(false); ed.T.t = 0;
    const { AUD, PEAKS_PER_S } = await import('/src/services/audio.js');
    const sr = 48000, buffer = new AudioBuffer({ length: sr * 4, numberOfChannels: 1, sampleRate: sr }), d = buffer.getChannelData(0);
    for (let i = 0; i < sr; i++) d[i] = Math.sin(i / sr * 2 * Math.PI * 300) * .5;
    for (let i = 0; i < sr * .01; i++) d[sr * 2 + i] = Math.floor(i / 8) % 2 ? .8 : -.8;
    const peaks = new Float32Array(Math.ceil(4 * PEAKS_PER_S)); for (let i = 0; i < d.length; i++) peaks[Math.floor(i / sr * PEAKS_PER_S)] = Math.max(peaks[Math.floor(i / sr * PEAKS_PER_S)], Math.abs(d[i]));
    AUD.set('onda-prueba', { buffer, peaks });
    ed.doc.dur = 10;
    const L = ed.baseLayer(window.__CS.editorDefaults.audio('onda-prueba', 'estallido.wav')); L.start = 0; L.end = 4; L.id = 'cl-onda';
    ed.doc.layers.push(L); ed.sel = L.id; ed.commit(); ed.refresh(true);
  });
  await expect(page.locator('#mod-motion .tlbar[data-id="cl-onda"] canvas.tlbarwave')).toHaveCount(1);
}
const onda = page => page.locator('#mod-motion .tlbar[data-id="cl-onda"] canvas.tlbarwave');
/* del lienzo: ancho y alto en píxeles físicos, tamaño en pantalla, si algún píxel es semitransparente y las columnas con señal */
const medir = loc => loc.evaluate(cv => {
  const w = cv.width, h = cv.height, d = cv.getContext('2d').getImageData(0, 0, w, h).data, r = cv.getBoundingClientRect(), cols = [];
  let semi = 0;
  for (let x = 0; x < w; x++) { let on = false; for (let y = 0; y < h; y++) { const a = d[(y * w + x) * 4 + 3]; if (a) on = true; if (a && a !== 255) semi++; } cols.push(on); }
  return { w, h, cssW: r.width, cssH: r.height, semi, cols };
});
const rachas = cols => { const out = []; let n = 0; for (const c of [...cols, false]) { if (c) n++; else { if (n) out.push(n); n = 0; } } return out; };

for (const dpr of [2, 1.25]) {
  test.describe(`pantalla ×${dpr}`, () => {
    test.use({ deviceScaleFactor: dpr });

    test('el lienzo de la onda tiene los píxeles físicos de la pantalla, sin semitransparencias (nada de imagen estirada)', async ({ page }) => {
      await preparar(page);
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(dpr);
      const m = await medir(onda(page));
      expect(Math.abs(m.w - m.cssW * dpr)).toBeLessThanOrEqual(1.01); // un píxel del lienzo = un píxel físico
      expect(Math.abs(m.h - m.cssH * dpr)).toBeLessThanOrEqual(1.01);
      expect(m.semi).toBe(0); // todos los bordes son de un píxel completo
      expect(m.cols.filter(Boolean).length).toBeGreaterThan(20);
    });

    test('con zoom la onda se recalcula para ese zoom: el estallido de 10 ms mide 10 ms en píxeles', async ({ page }) => {
      await preparar(page);
      const info = await page.evaluate(() => { const T = window.__CS.MODS.motion.timeline; T.maxZoom = () => 20; /* sin el tope de M.2: aquí se mide la onda a 20× */ T.setZoom(20, 0); T.scroller.scrollLeft = 0; return { trW: T.track.getBoundingClientRect().width, dur: window.__CS.MODS.motion.timeline.span }; });
      // segundo 2,000: se lleva al borde izquierdo de lo visible (con unos 60 px de margen)
      await page.evaluate(({ trW, dur }) => { const T = window.__CS.MODS.motion.timeline; T.scroller.scrollLeft = 2 * trW / dur - 60; }, info);
      await expect.poll(async () => rachas((await medir(onda(page))).cols).some(n => n > 20 && n < 90)).toBeTruthy();
      const m = await medir(onda(page)), esperado = .01 * info.trW / info.dur * dpr; // 10 ms en píxeles físicos
      const burst = rachas(m.cols).filter(n => n < esperado * 3);
      expect(burst.length).toBeGreaterThan(0);
      expect(Math.abs(burst[0] - esperado)).toBeLessThanOrEqual(3);
      expect(m.semi).toBe(0);
      expect(m.w).toBeLessThan(1440 * dpr); // un lienzo del tamaño de lo visible, no de toda la barra ampliada 20×
      expect(Math.abs(m.w - m.cssW * dpr)).toBeLessThanOrEqual(1.01);
    });

    test('al recortar el principio la onda se recorta con el clip', async ({ page }) => {
      await preparar(page);
      expect((await medir(onda(page))).cols[2]).toBe(true); // el tono del segundo 0 está en el borde izquierdo
      await page.evaluate(() => { const ed = window.__CS.MODS.motion, L = ed.doc.layers.find(l => l.id === 'cl-onda'); ed.trimStart(L, 1.5); ed.commit(); ed.refresh(true); });
      const m = await medir(onda(page));
      expect(m.cols.slice(0, 3).some(Boolean)).toBe(false); // lo que queda empieza en silencio…
      expect(rachas(m.cols).length).toBe(1); // …y solo queda el estallido
    });
  });
}
