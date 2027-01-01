// Subfase I1.3: inspector con pestañas (2.4), densidad de paneles (2.8), Criterio 5 y Criterio 10.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test('Criterio 5: a 1920×945 en Motion con una capa de texto seleccionada, la pestaña Animación se ve entera sin scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 945 });
  await abrirApp(page, 'motion');
  await congelar(page);

  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    const L = ed.doc.layers.find(l => l.type === 'text' && !l.counter);
    ed.setSelection([L.id]);
    ed.refresh(false);
  });
  const props = page.locator('#mod-motion .ed-props');
  await props.getByRole('tab', { name: 'Animación' }).click();

  // secciones por defecto: Animación abierta; Palabra resaltada y Movimiento con fotogramas clave plegadas
  const secs = await props.evaluate(el => {
    const d = [...el.querySelectorAll('details.sec')].map(s => [s.querySelector('summary').textContent, s.open]);
    return { d, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
  });
  expect(secs.d).toEqual([
    ['Animación', true],
    ['Palabra resaltada', false],
    ['Movimiento con fotogramas clave', false],
  ]);
  expect(secs.scrollHeight).toBeLessThanOrEqual(secs.clientHeight);
});

test('Criterio 10 y 2.4: pestañas del inspector en Motion y Miniaturas (sin selección, 1 capa, varias capas y audio)', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 945 });
  await abrirApp(page, 'motion');
  await congelar(page);

  const mProps = page.locator('#mod-motion .ed-props');
  const mTabs = mProps.locator('[role="tab"]');
  await expect(mTabs).toHaveText(['Capa', 'Animación', 'Efectos', 'Escena']);

  // Sin nada seleccionado: se abre Escena; las otras pestañas dicen «Selecciona una capa»
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([]); ed.refresh(false); });
  await expect(mProps.locator('.propshead .colhead')).toHaveText('Escena');
  await expect(mProps.getByRole('tab', { name: 'Escena' })).toHaveAttribute('aria-selected', 'true');
  await expect(mProps.locator('summary', { hasText: 'Duración' })).toBeVisible();

  for (const name of ['Capa', 'Animación', 'Efectos']) {
    await mProps.getByRole('tab', { name }).click();
    await expect(mProps.locator('.tabpane')).toHaveText('Selecciona una capa');
  }

  // Con una capa de texto seleccionada: Capa, Animación, Efectos y Escena disponible
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    const L = ed.doc.layers.find(l => l.type === 'text' && !l.counter);
    ed.setSelection([L.id]);
    ed.refresh(false);
  });
  await expect(mProps.getByRole('tab', { name: 'Capa' })).toHaveAttribute('aria-selected', 'true');
  await expect(mProps.locator('summary', { hasText: 'Letra' })).toBeVisible();
  await expect(mProps.locator('summary', { hasText: 'Posición y orden' })).toBeVisible();
  await expect(mProps.locator('#motion-p-blend')).toHaveCount(0); // Fusión y máscara están en Efectos

  await mProps.getByRole('tab', { name: 'Efectos' }).click();
  await expect(mProps.locator('summary', { hasText: 'Sombra' })).toBeVisible();
  await expect(mProps.locator('#motion-p-blend')).toBeVisible();
  await expect(mProps.locator('#motion-p-matte')).toBeVisible();

  // Escena disponible con una capa seleccionada
  await mProps.getByRole('tab', { name: 'Escena' }).click();
  await expect(mProps.locator('summary', { hasText: 'Formato' })).toBeVisible();
  await expect(mProps.locator('summary', { hasText: 'Duración' })).toBeVisible();
  await expect(mProps.locator('summary', { hasText: 'Audio de referencia' })).toBeVisible();
  await expect(mProps.locator('summary', { hasText: 'Proyecto' })).toBeVisible();

  // La pestaña elegida se mantiene al cambiar de capa si existe, y pasa a Capa en una capa de audio
  await mProps.getByRole('tab', { name: 'Animación' }).click();
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    const sticker = ed.doc.layers.find(l => l.type === 'sticker');
    ed.setSelection([sticker.id]);
    ed.refresh(false);
  });
  await expect(mProps.getByRole('tab', { name: 'Animación' })).toHaveAttribute('aria-selected', 'true');

  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    const A = ed.baseLayer(window.__CS.editorDefaults.audio('aud-1', 'voz.wav'));
    A.start = 0; A.end = 3;
    ed.doc.layers.push(A);
    ed.setSelection([A.id]);
    ed.refresh(false);
  });
  await expect(mProps.getByRole('tab', { name: 'Capa' })).toHaveAttribute('aria-selected', 'true');
  await expect(mProps.getByRole('tab', { name: 'Animación' })).toHaveClass(/dim/);
  await expect(mProps.getByRole('tab', { name: 'Efectos' })).toHaveClass(/dim/);
  await expect(mProps.locator('summary', { hasText: 'Audio' })).toBeVisible();

  // Varias capas en Motion: Capa (MultiProps), Animación (Escalonar entradas), Efectos («Selecciona una sola capa») y Escena
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    const ids = ed.doc.layers.filter(l => l.type !== 'audio').slice(0, 3).map(l => l.id);
    ed.setSelection(ids);
    ed.refresh(false);
  });
  await expect(mProps.locator('.propshead .colhead')).toHaveText('3 capas');
  await expect(mProps.locator('summary', { hasText: 'Alinear' })).toBeVisible();
  await expect(mProps.locator('summary', { hasText: 'Grupo' })).toBeVisible();

  await mProps.getByRole('tab', { name: 'Animación' }).click();
  await expect(mProps.locator('summary', { hasText: 'Escalonar entradas' })).toBeVisible();

  await mProps.getByRole('tab', { name: 'Efectos' }).click();
  await expect(mProps.locator('.tabpane')).toHaveText('Selecciona una sola capa');

  // Miniaturas: solo Capa, Efectos y Escena (no existe Animación)
  await page.evaluate(() => location.replace('#miniaturas'));
  await expect(page.locator('#mod-miniaturas')).toBeVisible();
  const tProps = page.locator('#mod-miniaturas .ed-props');
  await expect(tProps.locator('[role="tab"]')).toHaveText(['Capa', 'Efectos', 'Escena']);
  await page.evaluate(() => { const ed = window.__CS.MODS.miniaturas; ed.setSelection([]); ed.refresh(false); });
  await expect(tProps.getByRole('tab', { name: 'Escena' })).toHaveAttribute('aria-selected', 'true');
  await expect(tProps.locator('summary', { hasText: 'Guías' })).toBeVisible();
});

test('Sección 2.8: densidad en los paneles (12 px, etiquetas 11 px, controles 24 px, cabeceras 24 px, pestañas 28 px)', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 945 });
  await abrirApp(page, 'motion');
  await congelar(page);
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion;
    const L = ed.doc.layers.find(l => l.type === 'text');
    ed.setSelection([L.id]);
    ed.refresh(false);
  });
  const m = await page.evaluate(() => {
    const p = document.querySelector('#mod-motion .ed-props');
    const tab = p.querySelector('[role="tab"][aria-selected="true"]');
    const sum = p.querySelector('details.sec > summary');
    const body = p.querySelector('.secbody');
    const lbl = p.querySelector('.flabel');
    const ctrl = p.querySelector('select, input[type=text]');
    return {
      panelFont: getComputedStyle(p).fontSize,
      labelFont: getComputedStyle(lbl).fontSize,
      tabH: Math.round(tab.getBoundingClientRect().height),
      sumH: Math.round(sum.getBoundingClientRect().height),
      ctrlH: Math.round(ctrl.getBoundingClientRect().height),
      secGap: getComputedStyle(body).rowGap,
      secPadBottom: getComputedStyle(body).paddingBottom,
    };
  });
  expect(m).toEqual({
    panelFont: '12px',
    labelFont: '11px',
    tabH: 28,
    sumH: 24,
    ctrlH: 24,
    secGap: '4px',
    secPadBottom: '6px',
  });
});
