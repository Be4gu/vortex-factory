import { test, expect } from './base.mjs';
import fs from 'node:fs';
import path from 'node:path';

const chat = p => p.locator('.chat'), ahora = p => p.locator('.marcha .ahora'), guardado = p => expect(p.locator('.guardado')).toHaveText('Guardado');
const convierte = async (page, tema = 'Ropa nueva') => { await page.locator('[data-id="res-1"]').getByRole('button', { name: 'Convertir en vídeo' }).click(); await page.getByLabel('Mes').fill('2027-01'); await page.getByLabel('Tema').fill(tema); await page.getByRole('button', { name: 'Crear el vídeo' }).click(); await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Canal de prueba · 2027-01 ${tema}`); };
const irA = async (page, n) => { await page.getByRole('heading', { level: 1 }).getByRole('button').click(); await page.getByRole('dialog').getByRole('button', { name: n }).click(); await expect(page.getByRole('dialog')).toHaveCount(0); };

test('convertir una idea en vídeo crea su pizarra, su nota y su carpeta, y no toca lo demás', async ({ mundo, page, pizarra }) => {
  mundo.escribe('Ideas/Ocho ideas.md', '# Ideas\n\n## 1. La Pedriza\nuno\n\n## 2. Ropa\n- **Miniatura:** mojado\n\n### Detalle\nmás\n\n---\n\n## 3. Bici\ntres\n'); const antes = mundo.foto(); await convierte(page);
  const nota = mundo.nota('Ideas/Ropa nueva.md'); expect(nota).toContain('tipo: idea-video'); expect(nota).toContain('carpeta: "2027-01 Ropa nueva"'); expect(nota).toContain('- **Miniatura:** mojado'); expect(nota).toContain('más'); expect(nota).not.toContain('uno'); expect(nota).not.toContain('tres');
  for (const f of Object.keys(antes)) expect(mundo.nota(f)).toBe(antes[f]);
  expect(fs.readdirSync(path.join(mundo.disco, '2027-01 Ropa nueva')).sort()).toEqual(['01 Brutos', '02 DaVinci', '03 Final', '04 Shorts', '05 Miniaturas', '06 Publicación', '07 Overlays']);
  await expect(page.locator('.t-encargo')).toContainText('Guion: Ropa'); await expect(page.locator('.t-receta')).toHaveCount(2); await expect(page.locator('.t-material')).toContainText('Ropa nueva'); await expect(page.locator('.senda')).toHaveCount(2); await expect(ahora(page)).toHaveText('Idea');
  await page.reload(); await expect(page.getByRole('heading', { level: 1 })).toContainText('Ropa nueva'); await irA(page, 'Ideas'); await expect(page.locator('.tarjeta')).toHaveCount(5); await pizarra.t('res-1').getByRole('button', { name: 'Abrir su vídeo' }).click(); await expect(page.locator('.t-encargo')).toContainText('Guion: Ropa');
});

test('el estado avanza solo: idea, guion, grabado, montado, y publicado a mano', async ({ mundo, page, pizarra }) => {
  await convierte(page); mundo.modo('guion'); await chat(page).getByRole('button', { name: 'Mira mi pizarra' }).click(); await chat(page).getByRole('button', { name: 'Adelante' }).click(); await expect(page.locator('.t-resultado')).toHaveCount(1); await expect(ahora(page)).toHaveText('Idea');
  await page.waitForTimeout(1600); await page.locator('.t-resultado').getByRole('button', { name: 'Aprobar' }).click(); await expect(ahora(page)).toHaveText('Guion');
  const pon = async (d, e) => { fs.writeFileSync(path.join(mundo.disco, '2027-01 Ropa nueva', d, 'v.mp4'), 'x'); await expect.poll(async () => { await page.evaluate(() => window.dispatchEvent(new Event('focus'))); return ahora(page).textContent(); }, { timeout: 19000, intervals: [1700] }).toBe(e); };
  test.setTimeout(70000); await pon('01 Brutos', 'Grabado'); await pon('03 Final', 'Montado');
  await page.getByRole('button', { name: 'Marcar publicado' }).click(); await expect(ahora(page)).toHaveText('Publicado'); await page.reload(); await expect(ahora(page)).toHaveText('Publicado'); await page.getByRole('button', { name: 'No está publicado' }).click(); await expect(ahora(page)).toHaveText('Montado');
});

test('si la idea ya tenía guion y revisión, se los lleva al día y allí siguen igual', async ({ mundo, page, pizarra }) => {
  mundo.modo('guion'); await pizarra.t('res-1').getByRole('button', { name: 'Hacer guion' }).click(); await chat(page).getByRole('button', { name: 'Adelante' }).click(); await expect(page.locator('.t-resultado')).toHaveCount(2); mundo.modo('revision'); const g = page.getByRole('article', { name: /Resultado.*Guion ropa/ });
  await g.getByRole('button', { name: 'Aprobar' }).click(); await g.getByRole('button', { name: /espectador/ }).click(); await chat(page).getByRole('button', { name: 'Adelante' }).click(); await expect(page.locator('.t-resultado')).toHaveCount(3); await guardado(page); const antes = mundo.guardada().tarjetas;
  await page.getByRole('button', { name: 'Ver todo' }).click(); await convierte(page); await expect(page.locator('.t-resultado')).toHaveCount(2); await expect(page.locator('.t-encargo')).toHaveCount(2); await expect(page.locator('.t-receta')).toHaveCount(2); await expect(page.locator('.e-mal')).toHaveCount(0); await expect(ahora(page)).toHaveText('Guion'); expect(mundo.guardada().tarjetas).toEqual(antes);
  mundo.escribe('Ideas/Ropa nueva.md', 'otra idea'); await expect(page.locator('.e-mal')).toHaveCount(2);
});

test('cada vídeo tiene su conversación y sus cambios', async ({ mundo, page, pizarra }) => {
  await page.getByLabel('Escribe a Claude').fill('hola'); await page.keyboard.press('Enter'); await expect(chat(page).locator('.m')).toHaveCount(2); await convierte(page); await expect(chat(page).locator('.m')).toHaveCount(0);
  await page.locator('.t-receta').first().click(); await page.keyboard.press('Delete'); await irA(page, 'Ideas'); await expect(page.locator('.tarjeta')).toHaveCount(5); await expect(chat(page).locator('.m')).toHaveCount(2); await expect(page.getByRole('button', { name: 'Deshacer' })).toBeDisabled(); await irA(page, /Ropa nueva/); await expect(page.locator('.t-receta')).toHaveCount(1);
});

test('un resultado que llega cuando estás en otra pizarra va a la suya', async ({ mundo, page, pizarra }) => {
  await convierte(page); mundo.modo('guion'); await chat(page).getByRole('button', { name: 'Mira mi pizarra' }).click(); await expect(chat(page).getByRole('button', { name: 'Adelante' })).toBeVisible(); fs.writeFileSync(path.join(mundo.raiz, 'modo'), 'medio'); await chat(page).getByRole('button', { name: 'Adelante' }).click(); await expect(chat(page)).toContainText('Buscando'); await irA(page, 'Ideas');
  await page.waitForTimeout(3500); await expect(page.locator('.tarjeta')).toHaveCount(5); await irA(page, /Ropa nueva/); await expect(page.locator('.t-resultado')).toHaveCount(1);
});

test('carpetas que ya existían: salen en la lista y se les puede hacer pizarra', async ({ mundo, page, pizarra }) => {
  await page.getByRole('heading', { level: 1 }).getByRole('button').click(); const d = page.getByRole('dialog'); await expect(d.locator('.suelta')).toHaveCount(1); await expect(d.locator('.suelta')).toContainText('Grabado'); await d.getByRole('button', { name: 'Crear pizarra' }).click(); await expect(page.getByRole('heading', { level: 1 })).toContainText('2026-03 Portugal'); await expect(ahora(page)).toHaveText('Grabado'); expect(fs.existsSync(path.join(mundo.disco, '2026-03 Portugal/01 Brutos/dia 1/a.mp4'))).toBe(true);
});

test('sin el disco de vídeos se puede planificar, y la carpeta se crea después', async ({ mundo, page, pizarra }) => {
  fs.renameSync(mundo.disco, mundo.disco + '-fuera'); await convierte(page); await expect(page.locator('.aviso')).toContainText('sin carpeta'); await expect(page.locator('.sin-disco')).toBeVisible(); await expect(ahora(page)).toHaveText('Idea'); expect(fs.existsSync(mundo.disco)).toBe(false);
  fs.renameSync(mundo.disco + '-fuera', mundo.disco); test.setTimeout(45000); await expect(async () => { await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await expect(page.getByRole('button', { name: 'Crear la carpeta' })).toBeVisible({ timeout: 1700 }); }).toPass({ timeout: 25000 }); await page.getByRole('button', { name: 'Crear la carpeta' }).click(); await expect(page.locator('.aviso')).toContainText('Carpeta creada'); expect(fs.existsSync(path.join(mundo.disco, '2027-01 Ropa nueva', '01 Brutos'))).toBe(true);
});

test('un disco lento no frena la pizarra', async ({ mundo, page }) => {
  const { url } = await mundo.arranca({ PIZARRA_DISCO_LENTO: '8000', PIZARRA_DISCO_TOPE: '2500' }), t = Date.now(); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await page.locator('[data-id="largos"]').click(); await page.keyboard.press('Delete'); await expect.poll(() => mundo.guardada().tarjetas.length).toBe(4); expect(Date.now() - t).toBeLessThan(2400);
});

test('nombres repetidos o malos no crean nada', async ({ mundo, page, pizarra, request }) => {
  await convierte(page); await irA(page, 'Ideas'); await pizarra.t('res-1').getByRole('button', { name: 'Aprobar' }).first().click(); await guardado(page); const antes = mundo.foto(), de = async (nombre, k = 0) => (await request.post(pizarra.url + 'api/video/prueba', { data: { nombre, idea: { de: 'res-1', k } } })).status();
  expect(await de('2027-01 Ropa nueva')).toBe(409); expect(await de('2027-02 Otra', 1)).toBe(409); expect(await de('2027-02 Otra', 2)).toBe(409); for (const n of ['Sin fecha', '2027-13 Mes raro', '2027-01 ', '']) expect(await de(n)).toBe(400);
  expect(mundo.foto()).toEqual(antes); expect(fs.readdirSync(mundo.disco)).toHaveLength(3); expect(await de('2027-03 ../../fuera')).toBe(200); expect(fs.readdirSync(mundo.raiz)).not.toContain('fuera');
});
