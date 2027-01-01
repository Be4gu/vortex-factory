// Galería «Mis animaciones» con carpetas y buscador.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { nuevaAnimacion } = require('./servidor-simulado');

test.use({ viewport: { width: 1440, height: 900 } });

const abrirGaleria = async page => {
  await page.locator('#mod-motion .tbgroup button', { hasText: 'Mis animaciones' }).click();
  await expect(page.locator('dialog.dialog .projbar')).toBeVisible();
};
const rec = (page, nombre) => page.evaluate(async nombre => {
  const { DB } = await import('/src/services/db.js');
  return (await DB.all('projects')).filter(p => p.name === nombre).map(p => ({ id: p.id, folder: p.folder, updated: p.updated }))[0];
}, nombre);
/* tres proyectos más, ya guardados, además del abierto «Con servidor» */
async function preparar(page) {
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
    for (const [i, name] of ['Ruta Pirineos', 'Canción de Óscar', 'Tercera'].entries()) {
      await DB.put('projects', { id: 'p' + i, schemaVersion: 1, kind: 'motion', name, updated: 1000 + i, doc: ed.blankDoc(), thumb: '' });
    }
  });
}
const tarjeta = (page, nombre) => page.locator('dialog.dialog .projcard:not(.new)', { hasText: nombre });
const mover = async (page, nombre, destino) => { await tarjeta(page, nombre).getByRole('button', { name: 'Mover' }).click(); await page.getByRole('menuitem', { name: destino, exact: true }).click(); };
const pedirCarpeta = async (page, nombre) => { await page.getByRole('button', { name: '+ Carpeta' }).click(); await page.getByLabel('Nombre de la carpeta').fill(nombre); await page.keyboard.press('Enter'); };

test('crear carpeta, mover con el menú y contar', async ({ page }) => {
  await preparar(page); await abrirGaleria(page);
  await pedirCarpeta(page, 'Pirineos');
  await expect(page.getByRole('tab', { name: 'Pirineos (0)' })).toBeVisible();
  await expect(page.getByText('Esta carpeta está vacía.')).toBeVisible();
  await page.getByRole('tab', { name: /^Todas/ }).click();
  await mover(page, 'Ruta Pirineos', 'Pirineos');
  await expect(page.getByRole('tab', { name: 'Pirineos (1)' })).toBeVisible();
  expect((await rec(page, 'Ruta Pirineos')).folder).toBe('Pirineos');
  expect((await rec(page, 'Ruta Pirineos')).updated).toBe(1000); // mover no es editar
  await expect(tarjeta(page, 'Ruta Pirineos').locator('.projfolder')).toHaveText('Pirineos');
  await page.getByRole('tab', { name: 'Pirineos (1)' }).click();
  await expect(page.locator('dialog.dialog .projcard:not(.new)')).toHaveCount(1);
});

test('buscar con y sin tilde en todas las carpetas; Escape vacía el campo sin cerrar', async ({ page }) => {
  await preparar(page); await abrirGaleria(page);
  await expect(page.locator('.projsearch')).toBeFocused();
  await page.getByRole('tab', { name: /^Sin carpeta/ }).click();
  await page.locator('.projsearch').fill('oscar');
  await expect(page.locator('dialog.dialog .projcard:not(.new)')).toHaveCount(1);
  await expect(tarjeta(page, 'Canción de Óscar')).toBeVisible();
  await page.locator('.projsearch').fill('ÓSCAR');
  await expect(page.locator('dialog.dialog .projcard:not(.new)')).toHaveCount(1);
  await page.locator('.projsearch').fill('zzz');
  await expect(page.getByText('No hay nada que se llame así.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.projsearch')).toHaveValue('');
  await expect(page.locator('dialog.dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
});

test('guardar el proyecto abierto conserva su carpeta, incluso tras moverlo', async ({ page }) => {
  await preparar(page); await abrirGaleria(page);
  await pedirCarpeta(page, 'Series'); await page.getByRole('tab', { name: /^Todas/ }).click();
  await mover(page, 'Con servidor', 'Series');
  await page.keyboard.press('Escape');
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion; ed.doc.bg = 'solido'; ed.doc.bgColor = '#123456'; ed.commit(); await ed.flushSave(); });
  const r = await rec(page, 'Con servidor');
  expect(r.folder).toBe('Series');
  expect(await page.evaluate(() => window.__CS.MODS.motion.pfolder)).toBe('Series');
  // y al reabrirlo, también
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js'); await ed.loadRecord(await DB.get('projects', 'p0')); await ed.loadRecord(await DB.get('projects', ed.pid === 'p0' ? 'p1' : 'p0')); });
  await page.evaluate(async id => { const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js'); await ed.loadRecord(await DB.get('projects', id)); ed.commit(); await ed.flushSave(); }, r.id);
  expect((await rec(page, 'Con servidor')).folder).toBe('Series');
});

test('borrar la carpeta deja los proyectos en «Sin carpeta»', async ({ page }) => {
  await preparar(page); await abrirGaleria(page);
  await pedirCarpeta(page, 'Temporal'); await page.getByRole('tab', { name: /^Todas/ }).click();
  await mover(page, 'Tercera', 'Temporal');
  await page.getByRole('tab', { name: 'Temporal (1)' }).click();
  await page.getByRole('button', { name: 'Borrar carpeta' }).click(); await page.getByRole('button', { name: /Seguro/ }).click();
  await expect(page.getByRole('tab', { name: /^Temporal/ })).toHaveCount(0);
  expect((await rec(page, 'Tercera')).folder).toBeUndefined();
  await expect(tarjeta(page, 'Tercera')).toBeVisible(); // pasa a «Sin carpeta», que es la pestaña mostrada
  await expect(page.getByRole('tab', { name: /^Sin carpeta \(\d+\)/ })).toBeVisible();
});

test('una animación nueva dentro de una carpeta cae en esa carpeta', async ({ page }) => {
  await preparar(page); await abrirGaleria(page);
  await pedirCarpeta(page, 'Nuevas');
  await page.locator('dialog.dialog .projcard.new').click();
  await expect.poll(() => page.evaluate(() => window.__CS.MODS.motion.pfolder)).toBe('Nuevas');
  await expect.poll(() => page.evaluate(async () => { const { DB } = await import('/src/services/db.js'); const ed = window.__CS.MODS.motion; return (await DB.get('projects', ed.pid))?.folder; })).toBe('Nuevas');
});

test('orden «carpetas» de la bandeja: ordena por nombre (también los hechos a mano) sin tocar la fecha, y el abierto la conserva al guardar', async ({ page }) => {
  await preparar(page);
  const r = await page.evaluate(async () => {
    const { INBOX } = await import('/src/app.js'), ed = window.__CS.MODS.motion;
    const n = await INBOX.carpetas({ tipo: 'carpetas', asignar: [
      { modulo: 'animacion', nombre: 'Ruta Pirineos', carpeta: 'Montaña' },
      { modulo: 'animacion', nombre: ed.pname, carpeta: 'Abierta' },
      { modulo: 'animacion', nombre: 'No existe', carpeta: 'X' },
      { modulo: 'animacion', nombre: 'Tercera', carpeta: '' },
    ] });
    ed.commit(); await ed.flushSave(); // un guardado del abierto no lo saca de su carpeta
    return { n, pfolder: ed.pfolder, abierta: ed.pid };
  });
  expect(r.n).toBe(3);
  expect(r.pfolder).toBe('Abierta');
  expect(await rec(page, 'Ruta Pirineos')).toMatchObject({ folder: 'Montaña', updated: 1000 });
  expect((await rec(page, 'Tercera')).folder).toBeUndefined();
  const abierta = await page.evaluate(async id => { const { DB } = await import('/src/services/db.js'); return (await DB.get('projects', id)).folder; }, r.abierta);
  expect(abierta).toBe('Abierta');
});
