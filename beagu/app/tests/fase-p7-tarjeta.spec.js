// Fase P.7: «Tarjeta vídeo anterior» (miniatura, título y flecha hacia una esquina) como elemento rápido de Motion, con su formulario.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

test('tarjetaLayers: seis capas, esquina, colores y animación de entrada y salida', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { tarjetaLayers } = await import('/src/model/motion-elements.js');
    const sd = tarjetaLayers(1, 10, {}), ii = tarjetaLayers(1, 10, { esquina: 'ii', colorAcento: '#00aa00', colorTarjeta: 'rojo', titulo: 'Otro', miniatura: 'img-x' });
    const f = L => L.map(q => ({ n: q.name, type: q.type, x: Math.round(q.x), y: Math.round(q.y), rot: q.rot, fill: q.fill, src: q.src, text: q.text, inAnim: q.inAnim, outAnim: q.outAnim, start: q.start, end: q.end }));
    return { sd: f(sd), ii: f(ii) };
  });
  expect(r.sd).toHaveLength(6);
  const [fondo, foto, etiqueta, titulo, boton, flecha] = r.sd;
  // arriba a la derecha por defecto: la tarjeta pegada a ese rincón (con margen) y la flecha ↗ en su esquina exterior
  expect(fondo).toMatchObject({ type: 'shape', x: 1590, y: 275, fill: '#0B4250' });
  expect(foto).toMatchObject({ type: 'image', src: null }); expect(titulo.text).toBe('LA RUTA COMPLETA');
  expect(boton).toMatchObject({ x: 1850, y: 70, fill: '#6FE7F2' }); expect(flecha).toMatchObject({ x: 1850, y: 70, rot: -45 });
  expect(etiqueta.text).toBe('VÍDEO ANTERIOR');
  for (const L of r.sd) { expect(L.inAnim).not.toBe('none'); expect(L.outAnim).toBe('pop'); expect(L.end).toBe(7); }
  expect(r.sd.map(L => L.start)).toEqual([1, 1.12, 1.22, 1.3, 1.4, 1.5]); // entran escalonadas
  // abajo a la izquierda: sube el título, el color mal escrito vuelve al de por defecto y la flecha apunta ↙
  const [f2, foto2, , t2, , fl2] = r.ii;
  expect(f2).toMatchObject({ x: 330, y: 805, fill: '#0B4250' }); expect(foto2.src).toBe('img-x'); expect(t2.text).toBe('Otro');
  expect(fl2).toMatchObject({ x: 70, y: 1010, rot: 135 }); expect(r.ii[4].fill).toBe('#00aa00');
});

test('la tarjeta sale en Elementos, pregunta sus datos y se inserta con la foto de Medios', async ({ page }) => {
  const errores = []; page.on('pageerror', e => errores.push(e.message));
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { registerCanvas } = await import('/src/services/images.js');
    const cv = document.createElement('canvas'); cv.width = 160; cv.height = 90; const c = cv.getContext('2d'); c.fillStyle = '#3a7'; c.fillRect(0, 0, 160, 90);
    registerCanvas(cv, 'img-portada');
    ed.doc.media = [{ id: 'img-portada', kind: 'image', name: 'portada.png', w: 160, h: 90 }]; ed.renderPool();
    ed.doc.layers = []; ed.commit(); ed.T.setPlaying(false); ed.refresh(true);
  });
  const side = page.locator('#mod-motion');
  await side.getByRole('tab', { name: /Elementos/ }).click();
  await side.getByRole('searchbox', { name: 'Buscar elemento' }).fill('tarjeta');
  await side.locator('.elemitem', { hasText: 'Tarjeta vídeo anterior' }).click();
  const form = page.locator('form.camposform');
  await expect(form).toBeVisible();
  await expect(form.locator('#tj-miniatura option')).toHaveText(['Sin foto (hueco para ponerla)', 'portada.png']);
  await form.locator('#tj-titulo').fill('SUBIDA A LA MALICIOSA');
  await form.locator('#tj-miniatura').selectOption('img-portada');
  await form.locator('#tj-esquina').selectOption('si');
  await form.locator('#tj-color-acento').fill('#00ff00');
  await form.getByRole('button', { name: 'Insertar' }).click();
  await expect(form).toHaveCount(0);
  const capas = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.map(L => ({ n: L.name, type: L.type, src: L.src, text: L.text, fill: L.fill, x: Math.round(L.x), y: Math.round(L.y), rot: L.rot, group: L.group })));
  expect(capas).toHaveLength(6);
  expect(capas.find(L => L.type === 'image')).toMatchObject({ src: 'img-portada', x: 330 });
  expect(capas.find(L => L.n === 'Tarjeta · título').text).toBe('SUBIDA A LA MALICIOSA');
  expect(capas.find(L => L.n === 'Tarjeta · flecha')).toMatchObject({ x: 70, y: 70, rot: -135 });
  expect(capas.find(L => L.n === 'Tarjeta · botón').fill).toBe('#00ff00');
  // se dibuja: con la tarjeta puesta, el recuadro de la esquina deja de ser el fondo de la animación
  const pinta = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; ed.T.t = 3; ed.refresh(true); await new Promise(r => setTimeout(r, 200));
    const cv = ed.canvas, c = cv.getContext('2d'), k = cv.width / 1920, d = c.getImageData(Math.round(330 * k), Math.round(160 * k), 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  expect(pinta[1]).toBeGreaterThan(pinta[0]); // la miniatura de prueba es verde
  // deshacer quita las seis capas de una vez
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBe(0);
  // cancelar no inserta nada
  await side.locator('.elemitem', { hasText: 'Tarjeta vídeo anterior' }).click();
  await page.locator('form.camposform').getByRole('button', { name: 'Cancelar' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length)).toBe(0);
  expect(errores).toEqual([]);
});
