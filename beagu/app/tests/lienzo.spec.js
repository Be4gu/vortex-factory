// Lienzo libre (subfase 5.4): paneles en Preact, animación primero (I13), contador,
// secciones que no se cierran al repintar, exportación con Cancelar (I4) y lo heredado del editor común.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const ed = (page, fn, arg) => page.evaluate(([src, arg]) => new Function('ed', 'arg', `return (${src})(ed, arg)`)(window.__CS.MODS.motion, arg), [fn.toString(), arg]);
const elegir = (page, texto) => ed(page, (e, t) => e.selectFromList(e.doc.layers.find(l => l.text === t).id), texto);
const panel = page => page.locator('#mod-motion .ed-props');

test.beforeEach(async ({ page }) => { await abrirApp(page, 'motion'); await congelar(page); });

test('I13: la sección Animación va la primera, abierta y con la unidad en los campos', async ({ page }) => {
  await elegir(page, 'RESUMEN DE LA RUTA');
  await panel(page).getByRole('tab', { name: 'Animación' }).click();
  const primera = panel(page).locator('details.sec').first();
  await expect(primera.locator('summary')).toHaveText('Animación');
  await expect(primera).toHaveAttribute('open', '');
  await expect(page.locator('#motion-p-start')).toHaveValue('0,2');
  await expect(page.locator('#motion-p-start').locator('xpath=..').locator('.unit')).toHaveText('s');
  // y la reproducción se pausa al seleccionar (I12)
  await ed(page, e => e.T.setPlaying(true));
  await elegir(page, '+# m');
  expect(await ed(page, e => e.T.playing)).toBe(false);
});

test('Sin keepOpen: los cambios no rehacen el panel ni cierran las secciones', async ({ page }) => {
  await elegir(page, 'RESUMEN DE LA RUTA');
  const letra = panel(page).locator('details.sec', { has: page.locator('summary', { hasText: 'Letra' }) });
  await letra.locator('summary').click();
  await expect(letra).not.toHaveAttribute('open', '');
  await panel(page).getByRole('tab', { name: 'Animación' }).click();
  await page.locator('#motion-p-in').evaluate(s => { s.dataset.marca = '1'; });
  await page.locator('#motion-p-in').selectOption('pop');
  expect(await ed(page, e => e.selected().inAnim)).toBe('pop');
  await expect(page.locator('#motion-p-in')).toHaveAttribute('data-marca', '1'); // el mismo nodo: no se ha reconstruido
  await panel(page).getByRole('tab', { name: 'Capa' }).click();
  await expect(letra).not.toHaveAttribute('open', '');
});

test('Contador: Formato «Hora» cambia los campos y guarda los minutos', async ({ page }) => {
  await elegir(page, '# km');
  await panel(page).getByRole('tab', { name: 'Animación' }).click();
  await expect(page.locator('#motion-p-cnt')).toBeChecked();
  await expect(page.locator('#motion-p-cd')).toBeVisible();
  await page.locator('#motion-p-cfmt').selectOption('time');
  await expect(page.locator('#motion-p-cd')).toHaveCount(0);
  const desde = page.locator('#motion-p-cf');
  await desde.fill('10:30');
  await desde.press('Enter');
  expect(await ed(page, e => e.selected().cfrom)).toBe(630);
  await page.locator('#motion-p-cnt').uncheck();
  await expect(page.locator('#motion-p-cfmt')).toHaveCount(0);
});

test('Aparece y Desaparece no se cruzan y se pueden deshacer', async ({ page }) => {
  await elegir(page, 'RESUMEN DE LA RUTA');
  await panel(page).getByRole('tab', { name: 'Animación' }).click();
  const aparece = page.locator('#motion-p-start');
  await aparece.fill('9');
  await aparece.press('Enter');
  const L = await ed(page, e => ({ start: e.selected().start, end: e.selected().end }));
  expect(L.start).toBeCloseTo(L.end - .1, 5);
  await expect(aparece).toHaveValue('8,9');
  await page.locator('#mod-motion .stage').focus();
  await page.keyboard.press('Control+z');
  expect(await ed(page, e => e.doc.layers.find(l => l.text === 'RESUMEN DE LA RUTA').start)).toBe(.2);
});

test('I4: la exportación de vídeo del lienzo libre se puede cancelar', async ({ page }) => {
  let descargas = 0; page.on('download', () => descargas++);
  await page.keyboard.press('Control+e');
  const p = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await p.getByRole('button', { name: /^Exportar vídeo/ }).click();
  const cancelar = p.getByRole('button', { name: 'Cancelar exportación' });
  await expect(cancelar).toBeVisible();
  await expect(p.locator('.status').filter({ hasText: 'quedan' })).toBeVisible();
  await cancelar.click();
  await expect(p.locator('.status').filter({ hasText: 'Exportación cancelada.' })).toBeVisible();
  await expect(p.getByRole('button', { name: /^Exportar vídeo/ })).toBeEnabled();
  await page.waitForTimeout(500);
  expect(descargas).toBe(0);
});

test('Línea de tiempo: el cabezal se mueve arrastrando (en la regla y sobre él mismo)', async ({ page }) => {
  const caja = await page.locator('#mod-motion .tltracks').boundingBox();
  const x = s => caja.x + caja.width * s / 14; // 9 s de escena + 5 s de espacio libre tras el final
  await page.mouse.move(x(1), caja.y + 8);
  await page.mouse.down();
  await page.mouse.move(x(3), caja.y + 8, { steps: 4 });
  expect(await ed(page, e => e.T.t)).toBeCloseTo(3, 1);
  await page.mouse.move(x(5), caja.y + 8, { steps: 4 });
  await page.mouse.up();
  expect(await ed(page, e => e.T.t)).toBeCloseTo(5, 1);
  expect(await ed(page, e => e.T.playing)).toBe(false);
  // agarrar el cabezal encima de una barra lo mueve a él, no a la barra
  const antes = await ed(page, e => e.doc.layers.map(l => l.start).join());
  await ed(page, e => e.timeline.updatePlayhead());
  const filaY = (await page.locator('#mod-motion .tlrow').first().boundingBox()).y + 10;
  await page.mouse.move(x(5), filaY);
  await page.mouse.down();
  await page.mouse.move(x(7), filaY, { steps: 4 });
  await page.mouse.up();
  expect(await ed(page, e => e.T.t)).toBeCloseTo(7, 1);
  expect(await ed(page, e => e.doc.layers.map(l => l.start).join())).toBe(antes);
});

test('Ctrl + rueda: no amplía la página y en la línea de tiempo acerca y aleja', async ({ page }) => {
  // sobre el lienzo y la línea de tiempo queda anulado para el navegador; en el resto (M.4 / C-37) el navegador amplía la página
  const anula = sel => page.evaluate(s => !document.querySelector(s).dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true })), sel);
  expect(await anula('#mod-motion .tlscroll')).toBe(true);
  expect(await anula('.modtabs')).toBe(false);
  const sc = page.locator('#mod-motion .tlscroll');
  const b = await sc.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + 30);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -400);
  await page.keyboard.up('Control');
  await expect.poll(() => ed(page, e => e.timeline.zoom)).toBeGreaterThan(1.5);
  const r = await sc.evaluate(s => ({ ancho: s.scrollWidth > s.clientWidth + 10, marcas: s.querySelectorAll('.ruler span').length }));
  expect(r.ancho).toBe(true);
  expect(r.marcas).toBeGreaterThan(10); // marcas más finas que una por segundo
  // con zoom y desplazada hasta el final, ninguna barra se sale de la caja de la línea de tiempo
  const sale = await sc.evaluate(s => {
    s.scrollLeft = s.scrollWidth; const caja = s.closest('.timeline').getBoundingClientRect(), vis = s.getBoundingClientRect();
    return vis.right > caja.right - 1;
  });
  expect(sale).toBe(false);
  // el zoom se conserva al repintar la línea de tiempo y vuelve a 1× al alejar del todo
  await ed(page, e => e.refresh(true));
  expect(await ed(page, e => e.timeline.zoom)).toBeGreaterThan(1.5);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 3000);
  await page.keyboard.up('Control');
  await expect.poll(() => ed(page, e => e.timeline.zoom)).toBe(1);
});

test('M4 y M15 en el lienzo libre: nombre en la barra y texto sobre el lienzo', async ({ page }) => {
  const nombre = page.locator('#mod-motion input.projname');
  await nombre.fill('Balance de octubre');
  await nombre.press('Enter');
  expect(await ed(page, e => e.pname)).toBe('Balance de octubre');
  const p = await ed(page, e => { const L = e.doc.layers.find(l => l.text === 'RESUMEN DE LA RUTA'), r = e.canvas.getBoundingClientRect(); return { x: r.left + L.x / e.DW * r.width, y: r.top + L.y / e.DH * r.height }; });
  await page.mouse.dblclick(p.x, p.y);
  const caja = page.locator('#mod-motion .inlineedit');
  await expect(caja).toBeFocused();
  await page.keyboard.type('RESUMEN DE LA RUTA 2');
  await page.keyboard.press('Enter');
  await expect(caja).toHaveCount(0);
  expect(await ed(page, e => e.selected().text)).toBe('RESUMEN DE LA RUTA 2');
  await expect(page.locator('#motion-p-text')).toHaveValue('RESUMEN DE LA RUTA 2');
});
