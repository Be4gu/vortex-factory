import { test, expect, arrastra } from './base.mjs';
import fs from 'node:fs';
import path from 'node:path';

const guardado = page => expect(page.locator('.guardado')).toHaveText('Guardado');

test('abre la pizarra de ideas con sus tarjetas y flechas', async ({ mundo, page, pizarra }) => {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Canal de prueba · Ideas');
  await expect(pizarra.t('enc')).toContainText('Dame 8 ideas'); await expect(pizarra.t('enc')).toContainText('En enero');
  await expect(pizarra.t('canal')).toContainText('Vlogs de naturaleza y pesca.'); await expect(pizarra.t('canal')).toContainText('Actualizada el 20-12-2026');
  await expect(pizarra.t('res-1').locator('.idea')).toHaveCount(3); await expect(pizarra.t('res-1')).toContainText('1 aprobada'); await expect(pizarra.t('res-1').locator('.idea.no')).toContainText('Bici');
  expect(mundo.guardada().flechas).toEqual([['canal', 'enc'], ['receta', 'enc']]);
  await expect(page.locator('.senda')).toHaveCount(3);
});

test('nada de lo que se hace en la pizarra cambia las notas', async ({ mundo, page, pizarra }) => {
  const antes = mundo.foto();
  await arrastra(page, pizarra.t('canal').locator('h3'), [800, 760]);
  await pizarra.t('largos').click(); await pizarra.t('largos').getByRole('button', { name: 'Quitar' }).click();
  await pizarra.t('res-1').getByRole('button', { name: 'Aprobar' }).first().click();
  await pizarra.t('canal').locator('h3').dblclick(); await page.getByRole('button', { name: 'Cerrar' }).click();
  await guardado(page); expect(mundo.foto()).toEqual(antes);
});

test('mover, deshacer y encontrarla igual al volver', async ({ mundo, page, pizarra }) => {
  const x = () => mundo.guardada().tarjetas.find(t => t.id === 'canal').x;
  await arrastra(page, pizarra.t('canal').locator('h3'), [640, 760]); await expect.poll(x).not.toBe(0); const movida = x();
  await guardado(page); await page.reload(); await expect(pizarra.t('canal')).toHaveCSS('left', `${movida}px`);
  await arrastra(page, pizarra.t('canal').locator('h3'), [900, 760]); await expect.poll(x).not.toBe(movida);
  await page.keyboard.press('Control+z'); await expect.poll(x).toBe(movida);
});

test('cerrar justo después de cambiar algo no lo pierde', async ({ mundo, page, pizarra }) => {
  await pizarra.t('res-1').getByRole('button', { name: 'Aprobar' }).first().click(); await page.close();
  await expect.poll(() => mundo.guardada().tarjetas.find(t => t.id === 'res-1').ideas[0].estado).toBe('ok');
});

test('unir y soltar con flechas, solo hasta un encargo', async ({ mundo, page, pizarra }) => {
  await arrastra(page, pizarra.t('largos').locator('.asa'), pizarra.t('enc')); await expect.poll(() => mundo.guardada().flechas).toContainEqual(['largos', 'enc']);
  await arrastra(page, pizarra.t('largos').locator('.asa'), pizarra.t('canal')); await expect(page.locator('.aviso')).toContainText('hasta un encargo');
  await arrastra(page, pizarra.t('res-1').locator('.asa'), pizarra.t('enc')); await expect(page.locator('.aviso')).toContainText('sale de este encargo');
  await page.locator('.toca').first().evaluate(p => p.dispatchEvent(new MouseEvent('click', { bubbles: true }))); await expect.poll(() => mundo.guardada().flechas.length).toBe(2);
  await page.locator('.aviso').getByRole('button', { name: 'Deshacer' }).click(); await expect.poll(() => mundo.guardada().flechas.length).toBe(3);
});

test('añadir material, un encargo y una receta nueva', async ({ mundo, page, pizarra }) => {
  await pizarra.t('largos').click(); await page.keyboard.press('Delete'); await expect(pizarra.t('largos')).toHaveCount(0);
  await page.getByRole('button', { name: '+ Material' }).click(); await page.getByRole('searchbox').fill('LARG'); await page.getByRole('dialog').getByRole('button', { name: /Largos/ }).click();
  await expect(page.locator('.tarjeta.t-material')).toHaveCount(2);
  await page.getByRole('button', { name: '+ Encargo' }).click(); await page.getByLabel('Qué pides').fill('Un guion'); await page.getByLabel('Detalles').fill('Corto'); await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('.t-encargo', { hasText: 'Un guion' })).toContainText('Corto');
  await page.getByRole('button', { name: '+ Receta' }).click(); await page.getByRole('searchbox').fill('Títulos cortos'); await page.getByRole('button', { name: /Crear la receta/ }).click();
  await expect(page.getByRole('dialog', { name: 'Títulos cortos' })).toBeVisible(); expect(mundo.nota('Recetas/Títulos cortos.md')).toContain('tipo: receta');
  const cajas = await page.locator('.tarjeta').evaluateAll(l => l.map(e => e.getBoundingClientRect().toJSON()));
  cajas.forEach((a, i) => cajas.slice(i + 1).forEach(b => expect(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).toBe(false)));
});

test('cambiar una nota la guarda en Obsidian y deja copia de la anterior', async ({ mundo, page, pizarra }) => {
  const antes = mundo.nota('Datos/Largos.md'); await pizarra.t('largos').locator('h3').dblclick();
  await expect(page.getByRole('cell', { name: 'La Maliciosa' })).toBeVisible();
  await page.getByRole('button', { name: 'Cambiar la nota' }).click(); const caja = page.getByLabel('Texto de la nota'); await caja.fill((await caja.inputValue()).replace('funciona', 'gana'));
  await page.keyboard.press('Escape'); await expect(page.getByText('Tienes cambios sin guardar.')).toBeVisible(); await page.getByRole('button', { name: 'Seguir escribiendo' }).click();
  await page.getByRole('button', { name: 'Guardar en Obsidian' }).click(); await expect(page.locator('.aviso')).toContainText('guardada');
  expect(mundo.nota('Datos/Largos.md')).toBe(antes.replace('funciona', 'gana'));
  const copias = path.join(mundo.datos, 'prueba', 'copias', 'notas'); expect(fs.readFileSync(path.join(copias, fs.readdirSync(copias)[0]), 'utf8')).toBe(antes);
});

test('si la nota cambia en Obsidian mientras se edita, no la pisa', async ({ mundo, page, pizarra }) => {
  await pizarra.t('canal').locator('h3').dblclick(); await page.getByRole('button', { name: 'Cambiar la nota' }).click(); await page.getByLabel('Texto de la nota').fill('lo mío');
  mundo.escribe('Canal.md', 'lo de Obsidian'); await page.getByRole('button', { name: 'Guardar en Obsidian' }).click();
  await expect(page.getByRole('alert')).toContainText('ha cambiado fuera de la pizarra'); expect(mundo.nota('Canal.md')).toBe('lo de Obsidian'); await expect(page.getByLabel('Texto de la nota')).toHaveValue('lo mío');
  await page.getByRole('button', { name: 'Ver la de ahora' }).click(); await expect(page.locator('.lectura')).toHaveText('lo de Obsidian');
});

test('lo que cambia en Obsidian se ve solo, y una nota perdida se puede volver a buscar', async ({ mundo, page, pizarra }) => {
  mundo.escribe('Canal.md', '# Canal\n\nTexto nuevo desde Obsidian'); await expect(pizarra.t('canal')).toContainText('Texto nuevo desde Obsidian');
  fs.renameSync(path.join(mundo.notas, 'Canal.md'), path.join(mundo.notas, 'Mi canal.md')); await expect(pizarra.t('canal')).toContainText('No encuentro esta nota');
  await pizarra.t('canal').getByRole('button', { name: 'Buscarla' }).click(); await page.getByRole('dialog').getByRole('button', { name: /Mi canal/ }).click(); await expect(pizarra.t('canal')).toContainText('Texto nuevo desde Obsidian');
});

test('una nota no puede colar código', async ({ page, pizarra }) => {
  await pizarra.t('res-1').locator('h3').dblclick(); const l = page.locator('.lectura'); await expect(l).toContainText('<script>'); await expect(l.locator('img,script')).toHaveCount(0);
  await expect(l.locator('a')).toHaveCount(1); await expect(l.locator('a')).toHaveAttribute('href', 'https://example.com/a'); expect(await page.evaluate(() => window.colado)).toBeUndefined();
});

test('dos ventanas a la vez no se pisan', async ({ mundo, page, pizarra, context }) => {
  const otra = await context.newPage(); await otra.route('**/api/avisos', r => r.abort()); await otra.goto(pizarra.url); await expect(otra.locator('.tarjeta')).toHaveCount(5);
  await pizarra.t('res-1').getByRole('button', { name: 'Aprobar' }).first().click(); await guardado(page);
  await otra.locator('.tarjeta[data-id="largos"]').click(); await otra.keyboard.press('Delete'); await expect(otra.getByRole('alert')).toContainText('otra ventana');
  expect(mundo.guardada().tarjetas).toHaveLength(5); await otra.getByRole('button', { name: 'Ver la última' }).click(); await expect(otra.locator('.tarjeta[data-id="res-1"]')).toContainText('2 aprobadas');
});

test('si el servidor falla, avisa y no pierde lo hecho', async ({ page, pizarra }) => {
  await page.route('**/api/pizarra/**', r => r.abort()); await pizarra.t('largos').click(); await page.keyboard.press('Delete'); await expect(page.locator('.guardado')).toContainText('No se ha podido guardar');
  await page.unroute('**/api/pizarra/**'); await guardado(page);
});

test('una pizarra dañada no se machaca', async ({ mundo, page }) => {
  const f = path.join(mundo.datos, 'prueba', 'ideas.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{roto');
  const { url } = await mundo.arranca(); await page.goto(url); await expect(page.getByRole('alert')).toContainText('está dañada'); expect(fs.readFileSync(f, 'utf8')).toBe('{roto');
});

test('solo atiende a su ventana y no se sale de la carpeta de notas', async ({ mundo, request }) => {
  const { url } = await mundo.arranca(); fs.writeFileSync(path.join(mundo.raiz, 'secreto.md'), 'no');
  const de = async (ruta, o) => (await request.fetch(url + ruta, o)).status();
  expect(await de('api/canales', { headers: { origin: 'https://otra.web' } })).toBe(403); expect(await de('api/canales', { headers: { host: 'otra.web' } })).toBe(403); expect(await de('api/canales', { headers: { 'sec-fetch-site': 'cross-site' } })).toBe(403);
  for (const r of ['../../secreto.md', '..\\..\\secreto.md', 'C:/Windows/win.md', 'Recetas/../../../secreto.md', 'Pizarras/otra.canvas']) expect(await de('api/nota/prueba?ruta=' + encodeURIComponent(r))).toBeGreaterThanOrEqual(400);
  expect(await de('%2e%2e/servidor.mjs')).toBe(404); expect(await de('api/receta/prueba', { method: 'POST', data: { nombre: '../fuera' } })).toBe(400); expect(await de('api/receta/prueba', { method: 'POST', data: { nombre: 'Ideas' } })).toBe(409);
});

test('se apaga sola al cerrar la ventana', async ({ mundo, page }) => {
  const { url, proceso } = await mundo.arranca({ PIZARRA_ESPERA: '1200' }); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await page.waitForTimeout(1800); expect(proceso.exitCode).toBeNull();
  await page.close(); await expect.poll(() => proceso.exitCode).toBe(0);
});

test('lo que se cambia en una ventana se ve en la otra', async ({ page, pizarra, context }) => {
  const otra = await context.newPage(); await otra.goto(pizarra.url); await expect(otra.locator('.tarjeta')).toHaveCount(5); await expect(otra.locator('.guardado')).toHaveText('Guardado');
  await pizarra.t('largos').click(); await page.keyboard.press('Delete'); await expect(otra.locator('.tarjeta')).toHaveCount(4); await otra.locator('.tarjeta[data-id="canal"]').click(); await otra.keyboard.press('Delete'); await expect(page.locator('.tarjeta')).toHaveCount(3); await expect(page.locator('.fallo')).toHaveCount(0);
});
