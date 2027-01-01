// Subfase I1.1: armazón sin scroll de página, visor con ajuste de formato, línea de tiempo
// a todo lo ancho, scroll interno por panel, divisores arrastrables/teclado/guardado y barra de páginas.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

/* Criterio 1 y 2: sin scroll de página y el lienzo entero dentro del visor, con su proporción */
async function medirArmazon(page, mod) {
  return page.evaluate(mod => {
    const d = document.documentElement;
    const st = document.querySelector(`#mod-${mod} .stage`).getBoundingClientRect();
    const box = document.querySelector(`#mod-${mod} .stagebox`).getBoundingClientRect();
    return {
      sinScrollY: d.scrollHeight <= window.innerHeight,
      sinScrollX: d.scrollWidth <= window.innerWidth,
      cabeAncho: st.left >= box.left - 1 && st.right <= box.right + 1,
      cabeAlto: st.top >= box.top - 1 && st.bottom <= box.bottom + 1,
      ar: st.width / st.height,
      stageW: st.width, stageH: st.height,
    };
  }, mod);
}

for (const [w, h] of [[1920, 945], [1280, 720]]) {
  test(`Criterios 1, 2 y 4 (${w}×${h}): sin scroll de página, lienzo entero con su proporción y scroll interno`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });

    // Miniaturas: sin selección, texto, imagen y 3 capas
    await abrirApp(page, 'miniaturas');
    await congelar(page);
    await expect(page.locator('#mod-miniaturas')).toBeVisible();
    const casos = async mod => {
      // sin nada seleccionado
      await page.evaluate(m => { const ed = window.__CS.MODS[m]; ed.sel = null; ed.refresh(false); }, mod);
      expect(await medirArmazon(page, mod)).toMatchObject({ sinScrollY: true, sinScrollX: true, cabeAncho: true, cabeAlto: true });
      // capa de texto y cada pestaña del inspector abierta
      await page.evaluate(m => { const ed = window.__CS.MODS[m], L = ed.doc.layers.find(l => l.type === 'text'); ed.setSelection([L.id]); ed.refresh(false); }, mod);
      const tabs = page.locator(`#mod-${mod} .ed-props [role="tab"]`);
      const nTabs = await tabs.count();
      for (let i = 0; i < nTabs; i++) {
        await tabs.nth(i).click();
        expect(await medirArmazon(page, mod)).toMatchObject({ sinScrollY: true, sinScrollX: true, cabeAncho: true, cabeAlto: true });
      }
      await tabs.first().click();
      // capa de imagen
      await page.evaluate(m => { const ed = window.__CS.MODS[m]; let L = ed.doc.layers.find(l => l.type === 'image'); if (!L) { ed.push(ed.baseLayer(window.__CS.editorDefaults.image(null, 400))); L = ed.selected(); } else { ed.setSelection([L.id]); ed.refresh(false); } }, mod);
      expect(await medirArmazon(page, mod)).toMatchObject({ sinScrollY: true, sinScrollX: true, cabeAncho: true, cabeAlto: true });
      // 3 capas seleccionadas
      await page.evaluate(m => { const ed = window.__CS.MODS[m]; ed.setSelection(ed.doc.layers.slice(0, 3).map(l => l.id)); ed.refresh(false); }, mod);
      expect(await medirArmazon(page, mod)).toMatchObject({ sinScrollY: true, sinScrollX: true, cabeAncho: true, cabeAlto: true });
    };
    await casos('miniaturas');

    // Motion: los mismos casos + 30 capas + los 4 formatos (16:9, 9:16, 1:1 y 4:5)
    await page.evaluate(() => location.replace('#motion'));
    await expect(page.locator('#mod-motion')).toBeVisible();
    await casos('motion');

    for (const [aspect, ar] of [['16:9', 16 / 9], ['9:16', 9 / 16], ['1:1', 1], ['4:5', 4 / 5]]) {
      await page.evaluate(a => { const ed = window.__CS.MODS.motion; ed.doc.aspect = a; ed.syncSize(); ed.refresh(true); }, aspect);
      const m = await medirArmazon(page, 'motion');
      expect(m).toMatchObject({ sinScrollY: true, sinScrollX: true, cabeAncho: true, cabeAlto: true });
      expect(m.ar).toBeCloseTo(ar, 1);
    }

    // 30 capas en Motion: sin scroll de página y scroll interno en capas, línea de tiempo e inspector (Criterio 4)
    await page.evaluate(() => {
      const ed = window.__CS.MODS.motion; ed.doc.aspect = '16:9'; ed.syncSize();
      while (ed.doc.layers.length < 30) ed.doc.layers.push(ed.baseLayer({ type: 'text', text: 'Capa ' + ed.doc.layers.length, size: 60, fill: '#ffffff', start: 0, end: ed.doc.dur }));
      ed.setSelection([ed.doc.layers[0].id]); ed.refresh(true);
    });
    expect(await medirArmazon(page, 'motion')).toMatchObject({ sinScrollY: true, sinScrollX: true, cabeAncho: true, cabeAlto: true });
    const scrolls = await page.evaluate(() => {
      const check = sel => { const e = document.querySelector(sel), cs = getComputedStyle(e); return { overflow: cs.overflowY, scroll: e.scrollHeight > e.clientHeight }; };
      return { layers: check('#mod-motion .ed-layers'), props: check('#mod-motion .ed-props'), tl: check('#mod-motion .timeline') };
    });
    expect(scrolls.layers.overflow).toBe('auto'); // la columna izquierda de Motion (Medios y Elementos) ya no lleva la lista de capas
    expect(scrolls.props).toEqual({ overflow: 'auto', scroll: true });
    expect(scrolls.tl).toEqual({ overflow: 'auto', scroll: true });
  });
}

test('Criterio 3: la línea de tiempo de Motion ocupa todo el ancho y está debajo del visor y del inspector', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 945 });
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const tl = document.querySelector('#mod-motion .timeline').getBoundingClientRect();
    const st = document.querySelector('#mod-motion .ed-stagecol').getBoundingClientRect();
    const pr = document.querySelector('#mod-motion .ed-props').getBoundingClientRect();
    return { w: tl.width, vw: window.innerWidth, top: tl.top, stBottom: st.bottom, prBottom: pr.bottom };
  });
  expect(Math.abs(r.w - r.vw)).toBeLessThanOrEqual(24);
  expect(r.top).toBeGreaterThanOrEqual(r.stBottom);
  expect(r.top).toBeGreaterThanOrEqual(r.prBottom);
});

test('Criterios 6 y 7: divisores arrastrables, límites, persistencia, doble clic, resetAll y teclado con aria-valuenow', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 945 });
  await abrirApp(page, 'motion');
  const spL = page.locator('#mod-motion .splitter[data-pane="left"]');
  const spR = page.locator('#mod-motion .splitter[data-pane="right"]');
  const spT = page.locator('#mod-motion .splitter[data-pane="tl"]');

  await expect(spL).toHaveAttribute('aria-valuenow', '260');
  await expect(spR).toHaveAttribute('aria-valuenow', '340');

  // arrastrar el divisor izquierdo más allá del máximo (420 px): se queda en 420
  const bL = await spL.boundingBox();
  await page.mouse.move(bL.x + 3, bL.y + 40); await page.mouse.down();
  await page.mouse.move(bL.x + 300, bL.y + 40, { steps: 5 }); await page.mouse.up();
  await expect(spL).toHaveAttribute('aria-valuenow', '420');

  // teclado: flecha izquierda resta 16 px y anuncia el valor nuevo
  await spL.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(spL).toHaveAttribute('aria-valuenow', '404');

  // divisor de la línea de tiempo con flecha arriba (crece 16 px)
  const tl0 = Number(await spT.getAttribute('aria-valuenow'));
  await spT.focus();
  await page.keyboard.press('ArrowUp');
  expect(Number(await spT.getAttribute('aria-valuenow'))).toBe(tl0 + 16);

  // tras recargar la página se mantiene
  await abrirApp(page, 'motion');
  await expect(spL).toHaveAttribute('aria-valuenow', '404');
  expect(Number(await spT.getAttribute('aria-valuenow'))).toBe(tl0 + 16);

  // doble clic devuelve a la medida por defecto (260 px)
  await spL.dblclick();
  await expect(spL).toHaveAttribute('aria-valuenow', '260');

  // resetAll (lo que llamará «Ver › Restablecer paneles») devuelve todos
  await page.evaluate(() => window.__CS.MODS.motion.panes.resetAll());
  await expect(spT).toHaveAttribute('aria-valuenow', String(tl0));
});

test('Criterio 13 y 14: barra de páginas abajo, cambio de hash y pantallas pequeñas con scroll de página', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 945 });
  await abrirApp(page, 'miniaturas');
  const nav = await page.locator('nav.modtabs').boundingBox();
  expect(Math.round(nav.y + nav.height)).toBe(945);
  expect(Math.round(nav.height)).toBe(40);

  await page.evaluate(() => { location.hash = '#motion'; }); await expect(page.locator('nav.modtabs button[data-mod="motion"]')).toBeVisible();
  expect(await page.evaluate(() => [window.__CS.ACTIVE, location.hash])).toEqual(['motion', '#motion']);
  await abrirApp(page, 'motion');
  expect(await page.evaluate(() => window.__CS.ACTIVE)).toBe('motion');
  await expect(page.locator('#mod-motion')).toBeVisible();

  // a 1024×768 y a 375×812 vuelve al scroll de página y sin divisores visibles
  for (const [w, h] of [[1024, 768], [375, 812]]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await page.evaluate(() => ({
      overflow: getComputedStyle(document.documentElement).overflowY,
      splitter: getComputedStyle(document.querySelector('#mod-motion .splitter')).display,
    }));
    expect(r.overflow).not.toBe('hidden');
    expect(r.splitter).toBe('none');
  }
});
