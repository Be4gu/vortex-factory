// Subfase I1.4: columna izquierda con pestañas y pestaña Elementos (2.3, Criterio 11),
// línea de tiempo con cabeceras de pista (2.5, Criterio 12), Gráficos guiados en el armazón (2.7)
// y pantallas de menos de 1280 px con scroll de página (2.9, Criterio 14).
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test('Criterio 11 y 2.3: pestañas de la columna izquierda, buscador «sub» en Elementos y arrastrar al lienzo', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 945 });
  await abrirApp(page, 'motion');
  await congelar(page);

  const sideM = page.locator('#mod-motion .ed-layers');
  const tabsM = sideM.locator('[role="tablist"] [role="tab"]');
  await expect(tabsM).toHaveText(['Medios', 'Elementos']); // en Motion no hay pestaña Capas: hacen su papel las cabeceras de pista
  await expect(tabsM.nth(0)).toHaveAttribute('aria-selected', 'true');

  // Pestaña Medios: sin max-height de 320 px en .medialist
  await tabsM.filter({ hasText: 'Medios' }).click();
  await expect(tabsM.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(sideM.locator('.mediapool')).toBeVisible();
  const maxH = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    ed.doc.media = [{ id: 'm1', kind: 'image', name: 'foto.png', w: 100, h: 100 }];
    ed.renderPool();
    return getComputedStyle(document.querySelector('#mod-motion .medialist')).maxHeight;
  });
  expect(maxH).toBe('none');

  // Pestaña Elementos: buscador «sub» deja en Elementos rápidos «Título con subrayado», «Subtítulo con palabra resaltada» y «Suscríbete»
  await tabsM.filter({ hasText: 'Elementos' }).click();
  await expect(tabsM.nth(1)).toHaveAttribute('aria-selected', 'true');
  const search = sideM.getByRole('searchbox', { name: 'Buscar elemento' });
  await expect(search).toBeVisible();
  await search.fill('sub');

  const quicksSec = sideM.locator('details.sec', { has: page.locator('summary', { hasText: 'Elementos rápidos' }) });
  await expect(quicksSec.locator('.elemitem')).toHaveText([
    'Título con subrayado',
    'Subtítulo con palabra resaltada',
    'Suscríbete',
  ]);
  const shapesSec = sideM.locator('details.sec', { has: page.locator('summary', { hasText: 'Formas' }) });
  await expect(shapesSec.locator('.elemitem')).toHaveText(['Subrayado']);

  // Arrastrar uno al lienzo: se inserta en el punto soltado
  const antes = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.length);
  const pt = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, r = ed.canvas.getBoundingClientRect();
    return { x: r.left + 480 / ed.DW * r.width, y: r.top + 320 / ed.DH * r.height };
  });
  await quicksSec.locator('.elemitem', { hasText: 'Título con subrayado' }).dragTo(page.locator('#mod-motion .stage'), {
    targetPosition: {
      x: pt.x - (await page.locator('#mod-motion .stage').boundingBox()).x,
      y: pt.y - (await page.locator('#mod-motion .stage').boundingBox()).y,
    },
  });
  const colocado = await page.evaluate(async () => {
    const { bounds } = await import('/src/ui/editor/selection.js');
    const ed = window.__CS.MODS.motion, ls = ed.selLayers(), B = bounds(ls);
    return { n: ed.doc.layers.length, selCount: ls.length, cx: Math.round((B.x0 + B.x1) / 2), cy: Math.round((B.y0 + B.y1) / 2) };
  });
  expect(colocado.n).toBe(antes + 2);
  expect(colocado.selCount).toBe(2);
  expect(Math.abs(colocado.cx - 480)).toBeLessThanOrEqual(4);
  expect(Math.abs(colocado.cy - 320)).toBeLessThanOrEqual(4);

  // Persistencia de la pestaña en beagu-studio-paneles y Miniaturas con Capas y Elementos
  const guardado = await page.evaluate(() => JSON.parse(localStorage.getItem('beagu-studio-paneles')).motion.tabs.left);
  expect(guardado).toBe('elementos');

  await page.evaluate(() => location.replace('#miniaturas'));
  await expect(page.locator('#mod-miniaturas')).toBeVisible();
  const tabsT = page.locator('#mod-miniaturas .ed-layers [role="tablist"] [role="tab"]');
  await expect(tabsT).toHaveText(['Capas', 'Elementos']);
});

test('Criterio 12 y 2.5 (pistas): cabeceras de pista de 180 px con nombre, ojo o silencio y candado; renombrar y regla fija', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 945 });
  await abrirApp(page, 'motion');
  await congelar(page);

  const tl = page.locator('#mod-motion .timeline');
  const hdrsCol = tl.locator('.tlhdrs');
  const box = await hdrsCol.boundingBox();
  expect(Math.round(box.width)).toBe(180);

  // El título «Línea de tiempo» lleva la ayuda en su atributo title
  await expect(hdrsCol.locator('.tlhead strong')).toHaveAttribute('title', /Arrastra los clips/);

  // Una cabecera por pista (el ejemplo trae un clip por pista: V1 abajo del todo): las de vídeo llevan ojo y candado; las de audio, silencio (M) y candado
  const pistas = await page.evaluate(() => ({
    doc: window.__CS.MODS.motion.doc.tracks.map(t => t.kind),
    cab: [...document.querySelectorAll('#mod-motion .tlhdr[data-track]')].map(h => ({
      nombre: h.querySelector('.tlhname').textContent, audio: h.classList.contains('tk-audio'),
      ojo: !!h.querySelector('button.vis'), silencio: !!h.querySelector('button.mute'), candado: !!h.querySelector('button.lock'),
    })),
  }));
  expect(pistas.cab.length).toBe(pistas.doc.length);
  expect(pistas.cab.filter(p => !p.audio).every(p => p.ojo && !p.silencio && p.candado)).toBe(true);
  expect(pistas.cab.filter(p => p.audio).every(p => !p.ojo && p.silencio && p.candado)).toBe(true);
  expect(pistas.cab.filter(p => !p.audio).map(p => p.nombre).at(-1)).toBe('V1'); // V1 es la de abajo del todo; Vn, la de arriba

  // Candado, ojo y doble clic para cambiar el nombre en la cabecera de la pista V1
  const v1 = hdrsCol.locator('.tlhdr.tk-video').last(); // V1, la de abajo del todo
  await v1.locator('button.lock').click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.tracks.find(t => t.kind === 'video').locked)).toBe(true);
  await v1.locator('button.vis').click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.tracks.find(t => t.kind === 'video').hidden)).toBe(true);
  await v1.locator('.tlhmain').dblclick();
  await page.locator('#mod-motion .dialoghost input').fill('Metraje');
  await page.keyboard.press('Enter');
  await expect(hdrsCol.locator('.tlhdr.tk-video .tlhname').last()).toHaveText('Metraje');

  // Con 30 clips (30 pistas) y scroll vertical en la línea de tiempo, la regla y el título quedan fijos arriba
  const reglaFija = await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    while (ed.doc.layers.length < 30) ed.doc.layers.push(ed.baseLayer({ type: 'text', text: 'Extra ' + ed.doc.layers.length, size: 50, fill: '#fff', start: 0, end: ed.doc.dur }));
    ed.refresh(true);
    const root = document.querySelector('#mod-motion .timeline');
    const r0 = root.querySelector('.ruler').getBoundingClientRect().top;
    root.scrollTop = 240;
    root.dispatchEvent(new Event('scroll'));
    const r1 = root.querySelector('.ruler').getBoundingClientRect().top;
    const h1 = root.querySelector('.tlhead').getBoundingClientRect().top;
    return { scrolled: root.scrollTop > 100, diffRuler: Math.abs(r1 - r0), diffHead: Math.abs(h1 - r0) };
  });
  expect(reglaFija.scrolled).toBe(true);
  expect(reglaFija.diffRuler).toBeLessThanOrEqual(2);
  expect(reglaFija.diffHead).toBeLessThanOrEqual(2);
});

test('Criterio 14 y 2.9: a 1024×768 y 375×812 la app se usa con scroll de página y todo lo nuevo es accesible', async ({ page }) => {
  for (const [w, h] of [[1024, 768], [375, 812]]) {
    await page.setViewportSize({ width: w, height: h });
    await abrirApp(page, 'motion');
    await congelar(page);
    const info = await page.evaluate(() => ({
      bodyOverflow: getComputedStyle(document.body).overflowY,
      scrollH: document.documentElement.scrollHeight > window.innerHeight,
    }));
    expect(info.bodyOverflow).not.toBe('hidden');
    expect(info.scrollH).toBe(true);
    await expect(page.locator('#mod-motion .ed-layers [role="tab"]')).toHaveCount(2);
    await expect(page.locator('#mod-motion .ed-props [role="tab"]')).toHaveCount(4);
    await expect(page.locator('nav.modtabs [data-mod]')).toHaveCount(2);
  }
});
