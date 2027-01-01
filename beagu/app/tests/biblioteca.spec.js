// Biblioteca de elementos creados por Claude (tests/fixtures/biblioteca, generada con el propio conector):
// iconos en los stickers, grupos en los menús de los dos editores y {"type":"elemento"} en las escenas.
const { test, expect } = require('@playwright/test');
const { abrirApp, congelar } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const mod = (page, nombre, fn, arg) => page.evaluate(([n, src, arg]) => new Function('ed', 'arg', `return (${src})(ed, arg)`)(window.__CS.MODS[n], arg), [nombre, fn.toString(), arg]);

test('los grupos de la biblioteca se listan para el módulo y se insertan en el cabezal', async ({ page }) => {
  await abrirApp(page, 'motion', { biblioteca: true });
  await congelar(page, 2);
  const antes = await mod(page, 'motion', e => e.doc.layers.length);
  const nombres = await page.evaluate(async () => {
    const { libraryItems } = await import('/src/ui/editor/LibraryMenu.jsx');
    const items = libraryItems(window.__CS.MODS.motion, 'motion');
    items.find(i => i.label === 'Marcador de km').onSelect();
    return items.map(i => i.head || i.label);
  });
  expect(nombres).toContain('Creados por Claude');
  expect(nombres).toContain('Solo animación');
  expect(nombres).toContain('Marcador de km');
  const r = await mod(page, 'motion', e => ({ n: e.doc.layers.length, capas: e.doc.layers.slice(-3).map(L => ({ type: L.type, start: L.start, icon: L.icon })) }));
  expect(r.n).toBe(antes + 3);
  expect(r.capas.map(c => c.type)).toEqual(['shape', 'sticker', 'text']);
  expect(r.capas[0].start).toBeCloseTo(2, 5); // empieza donde está el cabezal
  expect(r.capas[1]).toMatchObject({ icon: 'tienda-de-campana', start: 2.2 });
  // y se deshace de una vez
  await page.locator('#mod-motion .stage').focus();
  await page.keyboard.press('Control+z');
  expect(await mod(page, 'motion', e => e.doc.layers.length)).toBe(antes);
});

test('los iconos de Claude salen en Elementos (los stickers de la app ya no), se dibujan y se pueden elegir en el panel', async ({ page }) => {
  await abrirApp(page, 'miniaturas', { biblioteca: true });
  const ed = page.locator('#mod-miniaturas');
  await expect(ed.getByRole('button', { name: 'Sticker', exact: true })).toHaveCount(0);
  await ed.getByRole('tab', { name: 'Elementos' }).click(); await expect(ed.locator('.elemspane').getByText('Stickers')).toHaveCount(0);
  await ed.locator('.elemspane').getByRole('button', { name: /^Tienda de campaña/ }).click();
  expect(await mod(page, 'miniaturas', e => e.selected().icon)).toBe('tienda-de-campana');
  await expect(ed.locator('.ed-props .colhead').first()).toHaveText('Icono Tienda de campaña');
  // en el panel, el icono elegido sale marcado en la rejilla, con su nombre
  await expect(ed.locator('.ed-props .icongrid button[aria-pressed="true"]')).toHaveAttribute('aria-label', /^Tienda de campaña \(Claude\)/);
  // el icono se dibuja: hay píxeles blancos en el centro del círculo (un icono que falta dibuja «?», que no los tendría así)
  const blancos = await page.evaluate(async () => {
    const { drawLayer } = await import('/src/engine/layers.js');
    const cv = document.createElement('canvas'); cv.width = cv.height = 200; const c = cv.getContext('2d');
    drawLayer(c, { type: 'sticker', icon: 'tienda-de-campana', fill: '#000000', size: 184, x: 100, y: 100, shadow: false });
    const d = c.getImageData(0, 0, 200, 200).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200 && d[i + 3] > 200) n++;
    return n;
  });
  expect(blancos).toBeGreaterThan(400);
});

test('formas de Claude: una sola capa desde el menú Forma, que se dibuja trazo a trazo en orden', async ({ page }) => {
  await abrirApp(page, 'motion', { biblioteca: true });
  await congelar(page, 1);
  const ed = page.locator('#mod-motion'), antes = await mod(page, 'motion', e => e.doc.layers.length);
  await ed.getByRole('button', { name: 'Forma', exact: true }).click();
  const menu = ed.locator('[role="menu"]');
  await expect(menu.getByText('Creadas por Claude')).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Subrayado doble' }).click();
  const L = await mod(page, 'motion', e => { const L = e.selected(); return { n: e.doc.layers.length, type: L.type, shape: L.shape, w: L.w, h: L.h }; });
  expect(L).toMatchObject({ n: antes + 1, type: 'shape', shape: 'subrayado-doble', w: 600, h: 90 }); // una capa, con la proporción del dibujo (400 × 60)
  await expect(ed.locator('.ed-props .colhead').first()).toHaveText('Subrayado doble');
  await ed.locator('.ed-props').getByRole('tab', { name: 'Animación' }).click();
  await expect(page.locator('#motion-p-in option[value="draw"]')).toHaveText('Se dibuja (formas)'); // ahora vale para todas las formas
  // «Se dibuja»: a mitad, la línea de arriba (trazo 0) ya está y la de abajo (trazo 1) aún no; al final, las dos
  const pinta = draw => page.evaluate(async draw => {
    const { drawCustomShape } = await import('/src/engine/vector.js');
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 60; const c = cv.getContext('2d');
    c.translate(200, 30); drawCustomShape(c, 'subrayado-doble', 400, 60, '#ffffff', 6, draw);
    const d = c.getImageData(0, 0, 400, 60).data, filas = [0, 0];
    for (let y = 0; y < 60; y++) for (let x = 0; x < 400; x++) if (d[(y * 400 + x) * 4 + 3] > 128) filas[y < 32 ? 0 : 1]++;
    return filas;
  }, draw);
  const mitad = await pinta(.5), entero = await pinta(1);
  expect(mitad[0]).toBeGreaterThan(1000); expect(mitad[1]).toBe(0);
  expect(entero[1]).toBeGreaterThan(800);
});

test('formas: trazos ahusados (fino a grueso) y rellenos que se descubren con «Se dibuja»', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { setCustomShapes, drawCustomShape } = await import('/src/engine/vector.js');
    const { cleanShape } = await import('/src/model/library.js');
    const ahusado = cleanShape({ forma: { viewBox: '0 0 400 100', trazos: [{ d: 'M20 50 L380 50', ahusado: { inicio: 0.1, fin: 2 } }] } });
    const perfil = cleanShape({ forma: { viewBox: '0 0 400 100', trazos: [{ d: 'M20 50 L380 50', ahusado: [0.1, 2, 0.1] }] } });
    const relleno = cleanShape({ forma: { viewBox: '0 0 400 100', trazos: [{ d: 'M0 20 L400 20 L400 80 L0 80 Z', relleno: true }] } });
    setCustomShapes([{ id: 'a', nombre: 'A', ...ahusado }, { id: 'p', nombre: 'P', ...perfil }, { id: 'r', nombre: 'R', ...relleno }]);
    const pinta = (id, draw) => {
      const cv = document.createElement('canvas'); cv.width = 400; cv.height = 100; const c = cv.getContext('2d');
      c.translate(200, 50); drawCustomShape(c, id, 400, 100, '#ffffff', 20, draw);
      const d = c.getImageData(0, 0, 400, 100).data;
      const alto = x => { let n = 0; for (let y = 0; y < 100; y++) if (d[(y * 400 + x) * 4 + 3] > 128) n++; return n; };
      return { alto, hay: x => alto(x) > 0 };
    };
    const a = pinta('a', 1), m = pinta('r', .5), pf = pinta('p', 1);
    return { inicio: a.alto(40), fin: a.alto(360), izquierda: m.hay(50), derecha: m.hay(350), perfil: [pf.alto(30), pf.alto(200), pf.alto(370)] };
  });
  expect(r.inicio).toBeLessThan(8);     // 0,1 × 20 px
  expect(r.fin).toBeGreaterThan(30);    // 2 × 20 px
  expect(r).toMatchObject({ izquierda: true, derecha: false }); // a mitad, el relleno solo se ve desde su primer punto
  // perfil como lista [0.1, 2, 0.1]: fino en los extremos, grueso en el centro
  expect(r.perfil[0]).toBeLessThan(10); expect(r.perfil[2]).toBeLessThan(10); expect(r.perfil[1]).toBeGreaterThan(30);
});

test('Miniaturas: libraryItems solo ofrece los grupos que sirven para miniaturas', async ({ page }) => {
  await abrirApp(page, 'miniaturas', { biblioteca: true });
  const labels = await page.evaluate(async () => {
    const { libraryItems } = await import('/src/ui/editor/LibraryMenu.jsx');
    const items = libraryItems(window.__CS.MODS.miniaturas, 'thumb');
    items.find(i => i.label === 'Marcador de km').onSelect();
    return items.filter(i => i.label).map(i => i.label);
  });
  expect(labels).toContain('Marcador de km');
  expect(labels).not.toContain('Solo animación');
  // en miniaturas el grupo se escala de 1920 a 1280 y no lleva tiempos
  const L = await mod(page, 'miniaturas', e => e.doc.layers.slice(-3).map(L => ({ x: Math.round(L.x), y: Math.round(L.y), start: L.start, size: L.size })));
  expect(L[0]).toMatchObject({ x: 640, y: 600 });
  expect(L[1].size).toBeCloseTo(130 * 1280 / 1920, 3);
  expect(L.every(c => c.start === undefined)).toBe(true);
});

test('sin biblioteca no cambia nada: ni menú «Elementos» ni apartado de Claude', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await expect(page.locator('#mod-miniaturas').getByRole('button', { name: 'Elementos', exact: true })).toHaveCount(0);
});

test('escenas de Claude: {"type":"elemento"} se convierte en las capas del grupo', async ({ page }) => {
  await abrirApp(page, 'motion', { biblioteca: true });
  const r = await page.evaluate(() => {
    const motion = window.__CS.normalizeScene({ layers: [{ type: 'elemento', nombre: 'Marcador de km', x: 960, y: 300, start: 1.5, escala: 2 }, { type: 'sticker', icon: 'tienda-de-campana' }, { type: 'elemento', nombre: 'no-existe' }] }, 'motion');
    const thumb = window.__CS.normalizeScene({ layers: [{ type: 'elemento', nombre: 'marcador-de-km' }] }, 'thumb');
    return { n: motion.layers.length, dur: motion.dur, badge: motion.layers[0], icono: motion.layers[3].icon, thumb: thumb.layers.map(L => L.type) };
  });
  expect(r.n).toBe(4); // 3 del grupo + el sticker; el elemento que no existe se ignora
  // el centro del grupo (870, 900 en el diseño) va a (960, 300); a escala 2 la placa queda a 2 × 90 px a la derecha
  expect(r.badge).toMatchObject({ type: 'shape', shape: 'badge', x: 1140, y: 300, w: 1120, start: 1.5 });
  expect(r.dur).toBeGreaterThanOrEqual(5.5); // la animación dura lo que pide el grupo (empieza en 1,5 y el texto acaba a los 4 s)
  expect(r.icono).toBe('tienda-de-campana');
  expect(r.thumb).toEqual(['shape', 'sticker', 'text']);
});
