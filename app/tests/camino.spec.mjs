import { test, expect, arrastra } from './base.mjs';

const chat = p => p.locator('.chat'), adelante = async (p, n) => { await chat(p).getByRole('button', { name: 'Adelante' }).click(); await expect(p.locator('.t-resultado')).toHaveCount(n); await expect(p.locator('.guardado')).toHaveText('Guardado'); };
const conGuion = async (mundo, page, pizarra) => { mundo.modo('guion'); await pizarra.t('res-1').getByRole('button', { name: 'Hacer guion' }).click(); await adelante(page, 2); return page.locator('.t-resultado', { hasText: 'Guion ropa nueva' }).first(); };

test('de la idea al guion, a la revisión y al guion corregido', async ({ mundo, page, pizarra }) => {
  await expect(pizarra.t('res-1').getByRole('button', { name: 'Hacer guion' })).toHaveCount(1); // solo la aprobada
  const g = await conGuion(mundo, page, pizarra), a = mundo.llamadas()[0].texto;
  expect(a).toContain('Guion: Ropa'); expect(a).toContain('solo para la idea «Ropa»'); expect(a).toContain('Frases clave, no texto literal'); expect(a).toContain('También puedes leer, si te hacen falta: Canal.md');
  await expect(pizarra.t('res-1').getByRole('button', { name: 'Ver guion' })).toBeVisible(); await expect(g.getByRole('button', { name: /espectador/ })).toHaveCount(0);
  mundo.modo('revision'); await g.getByRole('button', { name: 'Aprobar' }).click(); await g.getByRole('button', { name: 'Pasar al espectador impaciente' }).click(); await adelante(page, 3);
  const r = page.locator('.t-resultado', { hasText: 'Revisión de prueba' }); expect(mundo.llamadas()[2].texto).toContain('Di dónde te irías');
  mundo.modo('guion'); await r.getByRole('button', { name: 'Aprobar' }).click(); await r.getByRole('button', { name: 'Corregir el guion' }).click(); await adelante(page, 4);
  const t = mundo.llamadas()[4].texto; expect(t).toContain('Me iría en el segundo 12'); expect(t).toContain('## Gancho'); expect(t).toContain('Frases clave');
  await expect(page.locator('.e-mal')).toHaveCount(0); await page.reload(); await expect(page.locator('.t-resultado')).toHaveCount(4); await expect(page.locator('.e-mal')).toHaveCount(0);
  const cajas = await page.locator('.tarjeta').evaluateAll(l => l.map(e => [e.getAttribute('aria-label'), e.getBoundingClientRect().toJSON()])); const pisan = []; cajas.forEach(([x, a], i) => cajas.slice(i + 1).forEach(([y, b]) => { if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) pisan.push([x, y]); })); expect(pisan).toEqual([]);
});

test('cambiar la nota en Obsidian deja desfasado lo que la usó, y lo que sale de ello', async ({ mundo, page, pizarra }) => {
  await pizarra.t('enc').locator('h3').click(); await pizarra.t('enc').getByRole('button', { name: 'Pedírselo a Claude' }).click(); await adelante(page, 2); const ideas = page.getByRole('article', { name: /Ideas de prueba/ }); await expect(pizarra.t('res-1')).toContainText('Versión anterior');
  await ideas.getByRole('button', { name: 'Aprobar' }).first().click(); mundo.modo('guion'); await ideas.getByRole('button', { name: 'Hacer guion' }).click(); await adelante(page, 3); const g = page.getByRole('article', { name: /Resultado.*Guion ropa nueva/ });
  mundo.escribe('Canal.md', '# Canal\n\nAhora va de pesca'); await expect(ideas).toContainText('Desfasado'); await expect(ideas).toContainText('Ha cambiado «Canal»'); await expect(g).toContainText('que está desfasado');
  await ideas.getByRole('button', { name: 'Dejarlo como está' }).click(); await expect(page.locator('.e-mal')).toHaveCount(0); await expect(page.locator('.guardado')).toHaveText('Guardado'); await page.reload(); await expect(page.locator('.t-resultado')).toHaveCount(3); await expect(page.locator('.e-mal')).toHaveCount(0);
});

test('aprobar otra idea no toca el guion; quitar la suya sí', async ({ mundo, page, pizarra }) => {
  const g = await conGuion(mundo, page, pizarra); await pizarra.t('res-1').getByRole('button', { name: 'Aprobar' }).first().click(); await expect(pizarra.t('res-1')).toContainText('2 aprobadas'); await expect(g).not.toContainText('Desfasado');
  await pizarra.t('res-1').locator('.idea', { hasText: 'Ropa' }).getByRole('button', { name: /Volver a decidir/ }).click(); await expect(g).toContainText('Ya no usa «Ocho ideas»');
});

test('cambiar el encargo o sus flechas desfasa; deshacer lo arregla', async ({ mundo, page, pizarra }) => {
  const g = await conGuion(mundo, page, pizarra), enc = page.locator('.t-encargo', { hasText: 'Guion: Ropa' });
  await enc.locator('h3').dblclick(); await page.getByLabel('Detalles').fill('Más corto'); await page.getByRole('button', { name: 'Guardar' }).click(); await expect(g).toContainText('Has cambiado el encargo');
  await page.keyboard.press('Control+z'); await expect(g).not.toContainText('Desfasado'); await page.getByRole('button', { name: 'Ver todo' }).click();
  await arrastra(page, pizarra.t('largos').locator('.asa'), enc.locator('.cab')); await expect(g).toContainText('Ahora usa también «Largos»');
});

test('rehacer conserva la versión anterior, con sus retoques, y se los enseña a Claude', async ({ mundo, page, pizarra }) => {
  const g = await conGuion(mundo, page, pizarra), vieja = Object.keys(mundo.foto()).find(f => f.startsWith('Guiones/')); mundo.escribe(vieja, mundo.nota(vieja) + '\nMi retoque a mano'); mundo.escribe('Recetas/Guion a mi manera.md', '---\ntipo: receta\n---\n\n# Guion\n\nAhora con cámara');
  await expect(g).toContainText('Ha cambiado «Guion a mi manera»'); await g.getByRole('button', { name: 'Rehacer' }).click(); await expect.poll(() => mundo.llamadas().length).toBe(3); expect(mundo.llamadas()[2].texto).toContain('Mi retoque a mano'); await adelante(page, 3);
  expect(mundo.nota(vieja)).toContain('Mi retoque a mano'); await expect(page.locator('.t-resultado', { hasText: 'Versión anterior' })).toHaveCount(1); await expect(page.locator('.e-mal')).toHaveCount(0);
});

test('«mira mi pizarra» avisa de lo desfasado sin rehacerlo', async ({ mundo, page, pizarra }) => {
  await conGuion(mundo, page, pizarra); mundo.escribe('Recetas/Guion a mi manera.md', '---\ntipo: receta\n---\n\notra'); await expect(page.locator('.e-mal')).toHaveCount(1); await chat(page).getByRole('button', { name: 'Mira mi pizarra' }).click(); await expect(chat(page)).toContainText('un resultado desfasado'); expect(mundo.llamadas()).toHaveLength(2);
});
