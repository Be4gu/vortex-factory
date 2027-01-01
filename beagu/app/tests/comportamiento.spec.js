// Comportamientos de la auditoría UX que no se ven en una captura fija.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test('C1 · a 1024 px el lienzo no tapa la lista de capas al hacer scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await abrirApp(page, 'miniaturas');
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(100);
  const solapa = await page.evaluate(() => {
    const st = document.querySelector('#mod-miniaturas .ed-stagecol').getBoundingClientRect();
    const ly = document.querySelector('#mod-miniaturas .ed-layers').getBoundingClientRect();
    return st.bottom > ly.top + 1 && st.top < ly.bottom;
  });
  expect(solapa).toBe(false);
});

test('C2 · las escenas de Claude no cambian de módulo: aviso con «Abrir» e insignia', async ({ page }) => {
  await abrirApp(page, 'miniaturas', { inbox: true });
  const aviso = page.locator('#toast');
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText('Claude ha creado 6 escenas nuevas.');
  expect(await page.evaluate(() => window.__CS.ACTIVE)).toBe('miniaturas');
  await expect(page.locator('#mod-motion .badge')).toHaveText('6');
  // «Abrir la última» lleva al lienzo libre con esa escena
  await aviso.getByRole('button', { name: 'Abrir la última' }).click();
  await expect.poll(() => page.evaluate(() => window.__CS.ACTIVE)).toBe('motion');
  await expect(page.locator('#mod-motion .projname')).toHaveValue('Hola, Marcos');
  // al abrir la lista de proyectos desaparece la insignia y salen las 6 escenas + el ejemplo
  await page.locator('#mod-motion .tbgroup button', { hasText: 'Mis animaciones' }).click();
  await expect(page.locator('#mod-motion .badge')).toBeHidden();
  await expect(page.locator('#mod-motion .projcard:not(.new)')).toHaveCount(7);
});

test('I8 · Escape cierra el menú y devuelve el foco al botón', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  const boton = page.locator('#mod-miniaturas').getByRole('button', { name: 'Forma', exact: true });
  await boton.click();
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#mod-miniaturas .menu').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mod-miniaturas .menu').first()).toBeHidden();
  await expect(boton).toHaveAttribute('aria-expanded', 'false');
  await expect(boton).toBeFocused();
});

test('M12 · cambiar el #hash cambia de módulo y #plantillas redirige a #motion', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  await page.evaluate(() => { location.hash = '#motion'; });
  await expect.poll(() => page.evaluate(() => window.__CS.ACTIVE)).toBe('motion');
  await expect(page.locator('#mod-motion')).toBeVisible();

  await page.evaluate(() => { location.hash = '#plantillas'; });
  await expect.poll(() => page.evaluate(() => window.__CS.ACTIVE)).toBe('motion');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#motion');
  await expect(page.locator('#mod-motion')).toBeVisible();
});

test('I14 · reducir la duración avisa de las capas recortadas y se puede deshacer', async ({ page }) => {
  await abrirApp(page, 'motion');
  const campo = page.locator('#motion-d-dur');
  await campo.fill('4');
  await campo.press('Enter');
  const aviso = page.locator('#toast');
  await expect(aviso).toContainText(/Se han recortado \d+ capas/);
  await aviso.getByRole('button', { name: 'Deshacer' }).click();
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.dur)).toBe(9);
});

test('Claude: una escena con el mismo nombre sustituye a la suya, nunca a un proyecto tuyo, y «borrar» quita solo las suyas', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { INBOX } = await import('/src/app.js'), { DB } = await import('/src/services/db.js');
    const ed = window.__CS.MODS.motion, escena = n => ({ dur: 3, layers: [{ type: 'text', text: 'V' + n }] });
    const cuenta = async () => (await DB.all('projects')).filter(p => p.kind === 'motion' && p.name === 'Ruta').map(p => ({ claude: !!p.claude, texto: p.doc.layers[0]?.text }));
    await ed.newProject(ed.blankDoc(), 'Ruta'); // un proyecto tuyo con el mismo nombre
    const a = await INBOX.store({ tipo: 'animacion', nombre: 'Ruta', escena: escena(1) });
    const b = await INBOX.store({ tipo: 'animacion', nombre: 'Ruta', escena: escena(2) });
    const tras = await cuenta();
    await INBOX.remove({ tipo: 'borrar', modulo: 'animacion', nombre: 'Ruta' });
    return { primera: a.replaced, segunda: b.replaced, mismoId: a.id === b.id, tras, final: await cuenta() };
  });
  expect(r).toMatchObject({ primera: false, segunda: true, mismoId: true });
  expect(r.tras).toHaveLength(2); // el tuyo (vacío) y el de Claude, ya con la versión 2
  expect(r.tras.find(p => p.claude).texto).toBe('V2');
  expect(r.final).toHaveLength(1);
  expect(r.final[0].claude).toBe(false);
  await expect(page.locator('#toast')).toContainText('Claude ha borrado «Ruta»');
});

test('Claude: «editar» cambia solo lo indicado de su proyecto (por nombre o número de capa), quita y añade capas', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { INBOX } = await import('/src/app.js'), { DB } = await import('/src/services/db.js');
    await INBOX.store({ tipo: 'animacion', nombre: 'Editable', escena: { dur: 6, layers: [
      { type: 'text', text: 'TÍTULO', start: 0, fill: '#FFFFFF' }, { type: 'shape', shape: 'rect', start: 1 }, { type: 'shape', shape: 'circle', start: 2, name: 'Punto' }] } });
    await INBOX.edit({ tipo: 'editar', modulo: 'animacion', nombre: 'Editable', cambios: {
      escena: { dur: 4 },
      capas: [{ capa: 'título', start: 1.5, fill: '#FF0000', inventado: 1 }, { capa: 1, eliminar: true }, { capa: 'Punto', start: 9 }],
      nuevas: [{ type: 'text', text: 'NUEVA', start: 0.5 }] } });
    const p = (await DB.all('projects')).find(x => x.name === 'Editable');
    return { dur: p.doc.dur, capas: p.doc.layers.map(L => ({ type: L.type, text: L.text, start: L.start, end: L.end, fill: L.fill, name: L.name, inventado: L.inventado })) };
  });
  expect(r.dur).toBe(4);
  expect(r.capas.map(L => L.text || L.name)).toEqual(['TÍTULO', 'Punto', 'NUEVA']);
  expect(r.capas[0]).toMatchObject({ start: 1.5, fill: '#FF0000', end: 4 });
  expect(r.capas[0].inventado).toBeUndefined();
  expect(r.capas[1].start).toBeCloseTo(3.9, 5); // pedía 9: se queda dentro de la animación
  await expect(page.locator('#toast')).toContainText('Claude ha editado «Editable»');
});

test('JSZip se carga solo cuando hace falta', async ({ page }) => {
  await abrirApp(page, 'miniaturas');
  expect(await page.evaluate(() => !!window.JSZip)).toBe(false);
  expect(await page.evaluate(() => window.__CS.loadJSZip())).toBe(true);
  expect(await page.evaluate(() => typeof window.JSZip)).toBe('function');
});
