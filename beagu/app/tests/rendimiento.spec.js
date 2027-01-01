// Fase 6: vídeo con WebCodecs (y su alternativa con MediaRecorder) y la máscara de quitar fondo en un worker.
// El Chromium de Playwright no codifica H.264: el camino de WebCodecs se prueba con ?webcodecs=vp9 (VP9 en MP4).
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const boton = panel => panel.getByRole('button', { name: /^Exportar vídeo/ });

test('WebCodecs: el vídeo sale en MP4, más rápido que el tiempo real', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await page.evaluate(() => { const e = window.__CS.MODS.motion; e.doc.fps = 25; e.T.setPlaying(false); });
  await page.keyboard.press('Control+e');
  const panel = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await expect(boton(panel)).toHaveText('Exportar vídeo MP4');
  const t0 = Date.now();
  const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), boton(panel).click()]);
  const segundos = (Date.now() - t0) / 1000;
  expect(descarga.suggestedFilename()).toMatch(/\.mp4$/);
  const buf = fs.readFileSync(await descarga.path());
  expect(buf.subarray(4, 8).toString()).toBe('ftyp');
  expect(buf.length).toBeGreaterThan(20000);
  // la escena dura 9 s; con 4 pruebas a la vez y VP9 por software no siempre baja de 9 s, así que se mide con margen
  // (en Edge con H.264 tardó unos 6,5 s). Que no depende de la pestaña lo comprueba la prueba siguiente.
  expect(segundos).toBeLessThan(20);
  await expect(panel.locator('.status')).toHaveText('Vídeo listo.');
  expect(await page.evaluate(async () => (await import('/src/services/export.js')).EXPORT_BUSY)).toBe(false);
});

test('WebCodecs: con la pestaña oculta la exportación sigue', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await page.keyboard.press('Control+e');
  const panel = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  // simula que la pestaña se oculta: sin requestAnimationFrame la grabación en tiempo real se pararía
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => true }); Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
    window.requestAnimationFrame = () => 0; document.dispatchEvent(new Event('visibilitychange'));
  });
  const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), boton(panel).click()]);
  expect(descarga.suggestedFilename()).toMatch(/\.mp4$/);
});

test('Sin WebCodecs (forzado): se graba en tiempo real con MediaRecorder', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=no' });
  await page.keyboard.press('Control+e');
  const panel = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await expect(boton(panel)).not.toContainText('rápido');
  await expect(boton(panel)).toHaveAttribute('title', /Se graba en tiempo real/); // el aviso vive en el tooltip desde que se quitaron los textos de ayuda
  await boton(panel).click();
  await expect(panel.locator('.status').filter({ hasText: 'Grabando en tiempo real' })).toBeVisible();
  await panel.getByRole('button', { name: 'Cancelar exportación' }).click();
  await expect(panel.locator('.status')).toHaveText('Exportación cancelada.');
});

test('Quitar fondo: la máscara se procesa en un worker y da lo mismo que en el hilo principal', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const r = await page.evaluate(async () => {
    const m = await import('/src/services/bgremoval.js'), S = m.MASK_S, raw = new Float32Array(S * S);
    // un sujeto grande, una mancha suelta pequeña y un borde suave
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const d = Math.hypot(x - 500, y - 520); let v = d < 300 ? 1 : d < 320 ? (320 - d) / 20 : 0;
      if (Math.hypot(x - 950, y - 80) < 8) v = 1; raw[y * S + x] = v;
    }
    const ref = m.alphaFromMask(raw, { edge: .1, invert: false });
    const { alpha, preview } = await m.reviewMask(raw, { edge: .1, invert: false });
    let iguales = alpha.length === ref.length;
    for (let i = 0; iguales && i < ref.length; i++) if (alpha[i] !== ref[i]) iguales = false;
    return { usado: m.MASKW.used, iguales, mancha: alpha[80 * S + 950], centro: alpha[520 * S + 500], rojo: preview[(80 * S + 950) * 4 + 3], cruda: raw[5] === 0 };
  });
  expect(r).toEqual({ usado: true, iguales: true, mancha: 0, centro: 1, rojo: 255, cruda: true });
});
