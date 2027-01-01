import { test, expect, arrastra } from './base.mjs';
import fs from 'node:fs';
import path from 'node:path';

const chat = p => p.locator('.chat'), mira = p => chat(p).getByRole('button', { name: 'Mira mi pizarra' }).click(), adelante = p => chat(p).getByRole('button', { name: 'Adelante' }).click();
const pideOtra = async (page, pizarra) => { await pizarra.t('enc').locator('h3').click(); await pizarra.t('enc').getByRole('button', { name: 'Pedírselo a Claude' }).click(); };
const vive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('mira, cuenta lo que ha entendido, espera y deja el resultado en la pizarra', async ({ mundo, page, pizarra }) => {
  const antes = mundo.foto(); await pideOtra(page, pizarra);
  await expect(chat(page)).toContainText('Quieres ocho ideas para enero.'); await expect(chat(page)).toContainText('Sigo la receta: Ideas'); await expect(chat(page)).toContainText('Uso: Canal'); await expect(chat(page).locator('li code')).toHaveText('[__ marca]');
  expect(mundo.llamadas()).toHaveLength(1); expect(mundo.foto()).toEqual(antes); // hasta el visto bueno no se hace nada
  await adelante(page); await expect(chat(page)).toContainText('Haría primero la uno.');
  const nueva = page.locator('.t-resultado').last(); await expect(page.locator('.t-resultado')).toHaveCount(2); await expect(nueva.locator('.idea')).toHaveCount(2); await expect(nueva).toBeInViewport();
  const nuevas = Object.keys(mundo.foto()).filter(f => !(f in antes)); expect(nuevas).toHaveLength(1); expect(nuevas[0]).toMatch(/^Ideas\/\d{4}-\d\d-\d\d Ideas de prueba\.md$/);
  for (const f of Object.keys(antes)) expect(mundo.nota(f)).toBe(antes[f]);
  expect(mundo.nota(nuevas[0])).toContain('recetas: ["[[Ideas]]"]');
  await expect.poll(() => mundo.guardada().tarjetas.find(t => t.nota === nuevas[0])?.encargo).toBe('enc'); await expect.poll(() => mundo.charla().mensajes.at(-1).resultado.colocado).toBe(true);
  await page.reload(); await expect(page.locator('.t-resultado')).toHaveCount(2); await expect(chat(page)).toContainText('Haría primero la uno.'); await expect(chat(page)).toContainText('24 % de 5 horas');
});

test('Claude recibe solo lo unido, sin claves de pago y sin poder escribir', async ({ mundo, page, pizarra }) => {
  await pideOtra(page, pizarra); await expect(chat(page)).toContainText('Quieres ocho ideas'); await adelante(page); await expect(chat(page)).toContainText('Haría primero');
  const [a, b] = mundo.llamadas(); expect(a.texto).toContain('Vlogs de **naturaleza**'); expect(a.texto).toContain('Cada idea se apoya en un dato'); expect(a.texto).not.toContain('La montaña funciona');
  expect(b.args[b.args.indexOf('--resume') + 1]).toMatch(/^sesion-/);
  for (const l of [a, b]) { expect(l.claves).toEqual(['CLAUDE_CODE_DISABLE_AUTO_MEMORY']); expect(l.carpeta).toBe(fs.realpathSync(mundo.notas)); expect(l.args).toContain('--restricted'); expect(l.args[l.args.indexOf('--permission-mode') + 1]).toBe('dontAsk'); expect(l.args[l.args.indexOf('--tools') + 1]).not.toMatch(/Bash|Write|Edit|PowerShell/); }
});

test('sin encargos pendientes lo dice, y no gasta', async ({ mundo, page, pizarra }) => { await mira(page); await expect(chat(page)).toContainText('No hay ningún encargo pendiente'); expect(mundo.llamadas()).toHaveLength(0); });

test('usa las ideas aprobadas y avisa de lo viejo y de lo que falta', async ({ mundo, page, pizarra }) => {
  mundo.escribe('Datos/Largos.md', mundo.nota('Datos/Largos.md').replace('2026-12-20', '2025-01-01')); await page.getByRole('button', { name: '+ Encargo' }).click(); await page.getByLabel('Qué pides').fill('Guion de la ropa'); await page.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => mundo.guardada().tarjetas.some(t => t.titulo === 'Guion de la ropa')).toBe(true); const id = mundo.guardada().tarjetas.find(t => t.titulo === 'Guion de la ropa').id;
  for (const x of ['largos', 'res-1']) await arrastra(page, pizarra.t(x).locator('.asa'), pizarra.t(id).locator('.cab'));
  await mira(page); await expect(chat(page)).toContainText('Puede estar viejo'); await expect(chat(page)).toContainText('No has unido ninguna receta'); const t = mundo.llamadas()[0].texto; expect(t).toContain('ha aprobado solo estas ideas: «Ropa»'); expect(t).toContain('Ha descartado: «Bici»');
});

test('si cambia algo antes del visto bueno, vuelve a mirar', async ({ mundo, page, pizarra }) => {
  await pideOtra(page, pizarra); await expect(chat(page)).toContainText('Quieres ocho ideas'); mundo.escribe('Canal.md', '# Canal\n\nOtra cosa distinta');
  await adelante(page); await expect(chat(page)).toContainText('Has cambiado algo desde que miré'); await expect(chat(page).getByRole('button', { name: 'Adelante' })).toHaveCount(1); expect(mundo.llamadas().map(l => l.fase)).toEqual(['entender', 'entender']); expect(mundo.llamadas()[1].texto).toContain('Otra cosa distinta');
});

test('parar no deja nada a medias', async ({ mundo, page, pizarra }) => {
  const antes = mundo.foto(); await pideOtra(page, pizarra); await expect(chat(page)).toContainText('Quieres ocho ideas'); mundo.modo('lento'); await adelante(page);
  await expect(chat(page)).toContainText('Buscando en internet: ruta de prueba'); await expect(pizarra.t('enc')).toContainText('Trabajando'); const { pid } = mundo.llamadas().at(-1);
  await chat(page).getByRole('button', { name: 'Parar' }).click(); await expect(chat(page)).toContainText('Parado. No he cambiado nada.'); await expect.poll(() => vive(pid)).toBe(false); expect(mundo.foto()).toEqual(antes); await expect(page.locator('.t-resultado')).toHaveCount(1);
});

test('hablar suelto, con la misma conversación, y sin colar código', async ({ mundo, page, pizarra }) => {
  const caja = page.getByLabel('Escribe a Claude'); await caja.fill('¿Qué tal?'); await caja.press('Enter'); await expect(chat(page).locator('strong', { hasText: 'Ana' })).toBeVisible(); await expect(chat(page).locator('img')).toHaveCount(0); expect(await page.evaluate(() => window.colado)).toBeUndefined();
  await caja.fill('Otra'); await caja.press('Enter'); await expect.poll(() => mundo.llamadas().length).toBe(2); const [a, b] = mundo.llamadas(); expect(a.args).not.toContain('--resume'); expect(b.args).toContain('--resume');
  await expect(chat(page).getByRole('button', { name: 'Vaciar chat' })).toBeEnabled(); await chat(page).getByRole('button', { name: 'Vaciar chat' }).click(); await expect(chat(page).locator('.m')).toHaveCount(0);
});

for (const [modo, dice] of [['sin-sesion', 'no tiene tu sesión iniciada'], ['limite', 'límite de tu plan de Claude. Podrás seguir'], ['sin-red', 'Mira si tienes internet'], ['clave', 'clave de pago'], ['se-cae', 'no ha terminado']])
  test(`avisa claro: ${modo}`, async ({ mundo, page, pizarra }) => { mundo.modo(modo); await pideOtra(page, pizarra); await expect(chat(page).locator('.mal')).toContainText(dice); await expect(chat(page).getByRole('button', { name: 'Mira mi pizarra' })).toBeEnabled(); });

test('si la conversación ha caducado, sigue igualmente', async ({ mundo, page, pizarra }) => {
  await pideOtra(page, pizarra); await expect(chat(page)).toContainText('Quieres ocho ideas'); mundo.modo('caduca'); await adelante(page); await expect(chat(page)).toContainText('Haría primero la uno.'); expect(mundo.llamadas().at(-1).texto).toContain('Vlogs de **naturaleza**');
});

test('si se cierra la ventana, termina y lo pone al volver', async ({ mundo, page, context }) => {
  const { url, proceso } = await mundo.arranca({ PIZARRA_ESPERA: '900' }); await page.goto(url); const t = id => page.locator(`.tarjeta[data-id="${id}"]`); await pideOtra(page, { t }); await expect(chat(page)).toContainText('Quieres ocho ideas'); mundo.modo('medio'); await adelante(page); await expect(chat(page)).toContainText('Buscando'); await page.close();
  await expect.poll(() => mundo.charla().mensajes.at(-1).resultado?.colocado).toBe(false); await expect.poll(() => proceso.exitCode).toBe(0);
  const otra = await mundo.arranca(), p2 = await context.newPage(); await p2.goto(otra.url); await expect(p2.locator('.t-resultado')).toHaveCount(2); await expect.poll(() => mundo.charla().mensajes.at(-1).resultado.colocado).toBe(true);
});

test('un nombre raro o repetido no rompe ni pisa notas', async ({ mundo, page, pizarra }) => {
  mundo.modo('guion'); for (const n of [1, 2]) { await pideOtra(page, pizarra); await adelante(page); await expect(page.locator('.t-resultado')).toHaveCount(1 + n); }
  expect(fs.readdirSync(path.join(mundo.notas, 'Guiones')).map(f => f.slice(11)).sort()).toEqual(['Guion ropa nueva (2).md', 'Guion ropa nueva.md']);
});

test('quitar un resultado y volver a ponerlo desde el chat', async ({ page, pizarra }) => {
  await pideOtra(page, pizarra); await adelante(page); await expect(page.locator('.t-resultado')).toHaveCount(2); await expect(chat(page).getByRole('button', { name: 'Ver en la pizarra' })).toBeVisible(); await page.locator('.t-resultado.sel').getByRole('button', { name: 'Quitar' }).click(); await expect(page.locator('.t-resultado')).toHaveCount(1);
  await page.waitForTimeout(600); await expect(page.locator('.t-resultado')).toHaveCount(1); await chat(page).getByRole('button', { name: 'Volver a ponerlo' }).click(); await expect(page.locator('.t-resultado')).toHaveCount(2);
});

test('al abrir una versión nueva, la vieja deja paso y la ventana se pone al día', async ({ mundo, page }) => {
  const vieja = await mundo.arranca({ PIZARRA_VERSION: '1' }), PIZARRA_PUERTO = new URL(vieja.url).port; await page.goto(vieja.url); await expect(page.locator('.tarjeta')).toHaveCount(5); await page.evaluate(() => { window.soyVieja = true; });
  await page.locator('.tarjeta[data-id="largos"]').click(); await page.keyboard.press('Delete');
  const nueva = await mundo.arranca({ PIZARRA_VERSION: '2', PIZARRA_PUERTO }); expect(new URL(nueva.url).port).toBe(PIZARRA_PUERTO); await expect.poll(() => vieja.proceso.exitCode).toBe(0);
  await expect.poll(() => page.evaluate(() => window.soyVieja).catch(() => true), { timeout: 12000 }).toBeUndefined(); await expect(page.locator('.tarjeta')).toHaveCount(4);
});

test('el visto bueno sigue a mano después de hablar, y se puede dejar para luego', async ({ mundo, page, pizarra }) => {
  await pideOtra(page, pizarra); await expect(chat(page)).toContainText('¿Empiezo con «Dame 8 ideas»?'); const caja = page.getByLabel('Escribe a Claude'); await caja.fill('Sin nieve'); await caja.press('Enter'); await expect(chat(page).locator('.m.claude')).toHaveCount(2); await expect(chat(page).getByRole('button', { name: 'Adelante' })).toBeInViewport();
  await chat(page).getByRole('button', { name: 'Ahora no' }).click(); await expect(chat(page).getByRole('button', { name: 'Mira mi pizarra' })).toBeVisible(); expect(mundo.llamadas().map(l => l.fase)).toEqual(['entender', 'hablar']);
});
