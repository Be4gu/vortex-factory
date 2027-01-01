// Subfase I2.2: «Marcar tiempos» general (3.2, Criterio 19)
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.describe('Subfase I2.2: Marcar tiempos general (3.2, Criterio 19)', () => {
  test.use({ viewport: { width: 1920, height: 945 } });

  test('Criterio 19: 3 capas seleccionadas marcadas a 1, 2 y 3 s conservan su duración, Ctrl+Z las devuelve y Escape a mitad no cambia nada', async ({ page }) => {
    await abrirApp(page, 'motion');

    // Preparar escena con 3 capas de texto con duraciones conocidas
    await page.evaluate(async () => {
      const ed = window.__CS.MODS.motion;
      const doc = {
        dur: 10,
        fps: 30,
        bg: 'solido',
        bgColor: '#101820',
        layers: [
          { id: 'c1', type: 'text', text: 'CAPA UNO', x: 960, y: 300, start: 0, end: 3 },      // dur = 3
          { id: 'c2', type: 'text', text: 'CAPA DOS', x: 960, y: 500, start: 0.5, end: 4 },    // dur = 3.5
          { id: 'c3', type: 'text', text: 'CAPA TRES', x: 960, y: 700, start: 1, end: 5 },     // dur = 4
        ],
      };
      await ed.newProject(doc, 'Prueba Marcar Tiempos');
      ed.setSelection(['c1', 'c2', 'c3']);
      ed.refresh(true);
    });

    // Iniciar marcado desde el botón del transporte
    const markBtn = page.locator('#mod-motion .transport').getByRole('button', { name: 'Marcar tiempos' });
    await expect(markBtn).toBeVisible();
    await markBtn.click();

    // El aviso de marcar tiempos debe ser visible
    const markOver = page.locator('#mod-motion .stage .markover');
    await expect(markOver).toBeVisible();
    await expect(markOver.locator('p')).toContainText('(1/3)');

    // 1 s: primera pulsación de Espacio
    await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      ed.T.t = 1.0;
    });
    await page.keyboard.press('Space');
    await expect(markOver.locator('p')).toContainText('(2/3)');

    // 2 s: segunda pulsación de Espacio
    await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      ed.T.t = 2.0;
    });
    await page.keyboard.press('Space');
    await expect(markOver.locator('p')).toContainText('(3/3)');

    // 3 s: tercera pulsación de Espacio (última capa)
    await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      ed.T.t = 3.0;
    });
    await page.keyboard.press('Space');

    // Marcado finalizado: el aviso se oculta
    await expect(markOver).toBeHidden();

    // Comprobar que empiezan en 1, 2 y 3 s y conservan su duración (con margen de un fotograma: 1/30 ≈ 0.033 s)
    const layersResult = await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      const c1 = ed.layer('c1');
      const c2 = ed.layer('c2');
      const c3 = ed.layer('c3');
      return {
        c1: { start: c1.start, end: c1.end, len: c1.end - c1.start },
        c2: { start: c2.start, end: c2.end, len: c2.end - c2.start },
        c3: { start: c3.start, end: c3.end, len: c3.end - c3.start },
      };
    });

    const fr = 1 / 30;
    expect(Math.abs(layersResult.c1.start - 1.0)).toBeLessThanOrEqual(fr);
    expect(Math.abs(layersResult.c1.len - 3.0)).toBeLessThanOrEqual(fr);

    expect(Math.abs(layersResult.c2.start - 2.0)).toBeLessThanOrEqual(fr);
    expect(Math.abs(layersResult.c2.len - 3.5)).toBeLessThanOrEqual(fr);

    expect(Math.abs(layersResult.c3.start - 3.0)).toBeLessThanOrEqual(fr);
    expect(Math.abs(layersResult.c3.len - 4.0)).toBeLessThanOrEqual(fr);

    // Un solo Ctrl+Z las devuelve a como estaban antes de marcar
    await page.keyboard.press('Control+z');

    const restored = await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      const c1 = ed.layer('c1');
      const c2 = ed.layer('c2');
      const c3 = ed.layer('c3');
      return {
        c1: { start: c1.start, end: c1.end },
        c2: { start: c2.start, end: c2.end },
        c3: { start: c3.start, end: c3.end },
      };
    });

    expect(restored.c1).toEqual({ start: 0, end: 3 });
    expect(restored.c2).toEqual({ start: 0.5, end: 4 });
    expect(restored.c3).toEqual({ start: 1, end: 5 });

    // Escape a mitad no cambia nada
    await markBtn.click();
    await expect(markOver).toBeVisible();

    await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      ed.T.t = 1.5;
    });
    await page.keyboard.press('Space');
    await expect(markOver.locator('p')).toContainText('(2/3)');

    // Pulsar Escape
    await page.keyboard.press('Escape');
    await expect(markOver).toBeHidden();

    // Las capas deben quedar exactamente igual que antes de iniciar este segundo marcado
    const afterEscape = await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      const c1 = ed.layer('c1');
      const c2 = ed.layer('c2');
      const c3 = ed.layer('c3');
      return {
        c1: { start: c1.start, end: c1.end },
        c2: { start: c2.start, end: c2.end },
        c3: { start: c3.start, end: c3.end },
      };
    });

    expect(afterEscape.c1).toEqual({ start: 0, end: 3 });
    expect(afterEscape.c2).toEqual({ start: 0.5, end: 4 });
    expect(afterEscape.c3).toEqual({ start: 1, end: 5 });
  });

  test('Puntos de entrada: menú Editar › Marcar tiempos…, botón de transporte, botón Ahora y clic en el lienzo', async ({ page }) => {
    await abrirApp(page, 'motion');

    // Sin nada seleccionado: la opción de menú debe estar deshabilitada
    await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      ed.sel = null;
      ed.extra.clear();
      ed.refresh(false);
    });

    const menuEditar = page.locator('#mod-motion .menubar button', { hasText: 'Editar' });
    await menuEditar.click();
    const itemMarcar = page.getByRole('menuitem', { name: 'Marcar tiempos…' });
    await expect(itemMarcar).toBeDisabled();
    await page.keyboard.press('Escape');

    // Crear 2 capas y seleccionarlas: ahora debe estar habilitada
    await page.evaluate(async () => {
      const ed = window.__CS.MODS.motion;
      const doc = {
        dur: 8,
        fps: 30,
        layers: [
          { id: 'la', type: 'text', text: 'ALFA', x: 960, y: 300, start: 0, end: 2 },
          { id: 'lb', type: 'text', text: 'BETA', x: 960, y: 600, start: 1, end: 3 },
        ],
      };
      await ed.newProject(doc, 'Prueba Menú');
      ed.setSelection(['la', 'lb']);
      ed.refresh(true);
    });

    await menuEditar.click();
    await expect(itemMarcar).toBeEnabled();
    await itemMarcar.click();

    const markOver = page.locator('#mod-motion .stage .markover');
    await expect(markOver).toBeVisible();

    // Usar botón «Ahora» para marcar la primera capa
    await page.evaluate(() => { window.__CS.MODS.motion.T.t = 1.2; });
    await page.evaluate(() => {
      const b = document.querySelector('#mod-motion .stage .markover .btn.primary');
      if (b) b.click();
    });
    await expect(markOver.locator('p')).toContainText('(2/2)');

    // Usar clic en el lienzo (canvas) para marcar la segunda capa
    await page.evaluate(() => { window.__CS.MODS.motion.T.t = 2.4; });
    await page.evaluate(() => {
      const c = document.querySelector('#mod-motion .stage canvas');
      if (c) c.click();
    });

    await expect(markOver).toBeHidden();

    const finalTimes = await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      return {
        la: ed.layer('la').start,
        lb: ed.layer('lb').start,
      };
    });

    expect(Math.abs(finalTimes.la - 1.2)).toBeLessThanOrEqual(0.08);
    expect(Math.abs(finalTimes.lb - 2.4)).toBeLessThanOrEqual(0.08);
  });

  test('Marcar fases en una sola capa inteligente de tipo «fases»', async ({ page }) => {
    await abrirApp(page, 'motion');

    // Insertar una capa fases y seleccionarla
    await page.evaluate(async () => {
      const ed = window.__CS.MODS.motion;
      const L = ed.addSmart('fases');
      ed.setSelection([L.id]);
      ed.refresh(true);
    });

    // Iniciar marcado
    await page.evaluate(() => {
      window.__CS.MODS.motion.startMarking();
    });

    const markOver = page.locator('#mod-motion .stage .markover');
    await expect(markOver).toBeVisible();
    await expect(markOver.locator('p')).toContainText('PREPARAR (1/3)');

    // Marcar fase 1 en 0.5s, fase 2 en 2.0s, fase 3 en 3.5s
    const times = [0.5, 2.0, 3.5];
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      await page.evaluate(val => { window.__CS.MODS.motion.T.t = val; }, t);
      await page.keyboard.press('Space');
    }

    await expect(markOver).toBeHidden();

    const phases = await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      const L = ed.selected();
      return L.phases.map(p => p.start);
    });

    phases.forEach((p, i) => {
      expect(Math.abs(p - times[i])).toBeLessThanOrEqual(0.12);
    });

    // Ctrl+Z restaura los tiempos originales en un solo paso
    await page.keyboard.press('Control+z');
    const restoredPhases = await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      const L = ed.selected();
      return L.phases.map(p => p.start);
    });

    expect(restoredPhases).toEqual([1.0, 1.75, 2.5]);
  });
});
