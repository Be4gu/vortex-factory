import { test, expect } from './base.mjs';
import fs from 'node:fs';
import path from 'node:path';

const chat = p => p.locator('.chat'), franja = p => p.locator('.franja'), titulo = p => p.getByRole('heading', { level: 1 }), guardado = p => expect(p.locator('.guardado')).toHaveText('Guardado');
const hoyEs = (page, d) => page.clock.setFixedTime(new Date(d + 'T12:00:00'));
const irA = async (page, n) => { await titulo(page).getByRole('button').click(); await page.getByRole('dialog').getByRole('button', { name: n, exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0); };
const aShorts = async page => { await irA(page, 'Shorts'); await expect(titulo(page)).toHaveText('Canal de prueba · Shorts'); };
const fechas = async (page, a, b, n) => { await page.getByLabel('Último vídeo largo').fill(a); await page.getByLabel('Siguiente').fill(b); await page.getByLabel('Shorts del vídeo').fill(String(n)); };
const ciclo = async (page, a = '2026-12-27', b = '2027-01-10', n = 3) => { await franja(page).getByRole('button', { name: /fechas/ }).click(); await fechas(page, a, b, n); await page.getByRole('button', { name: 'Guardar' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0); };
const adelante = async (page, n) => { await chat(page).getByRole('button', { name: 'Adelante' }).click(); await expect(page.locator('.t-resultado')).toHaveCount(n); await guardado(page); };
const conIdeas = async page => { await franja(page).getByRole('button', { name: 'Pedir ideas' }).click(); await chat(page).getByRole('button', { name: 'Mira mi pizarra' }).click(); await adelante(page, 1); return page.getByRole('article', { name: /Ideas de prueba/ }); };
const guion = (page, n = 0) => page.getByRole('article', { name: /Resultado.*Guion ropa/ }).nth(n);

test('la pizarra de shorts nace con tus notas y no toca nada', async ({ mundo, page, pizarra }) => {
  const antes = mundo.foto(), ideas = mundo.guardada(); await aShorts(page);
  await expect(page.locator('.t-material')).toHaveCount(2); await expect(page.locator('.t-receta')).toHaveCount(3); await expect(page.locator('.t-material', { hasText: 'Mi equipo' })).toContainText('Botas de Decathlon, [… €].'); await expect(page.locator('.t-encargo')).toHaveCount(0); await expect(franja(page)).toContainText('Dime cuándo salen tus vídeos largos');
  await page.reload(); await expect(titulo(page)).toHaveText('Canal de prueba · Shorts'); await irA(page, 'Ideas'); await expect(franja(page)).toHaveCount(0); await expect(page.locator('.tarjeta')).toHaveCount(5);
  expect(mundo.foto()).toEqual(antes); expect(mundo.guardada().tarjetas).toEqual(ideas.tarjetas);
});

test('dice cuántos sueltos faltan, para qué días, y prepara el encargo', async ({ mundo, page, pizarra }) => {
  await hoyEs(page, '2026-12-23'); await page.reload(); await aShorts(page); await franja(page).getByRole('button', { name: 'Poner fechas' }).click();
  await fechas(page, '2026-12-27', '2026-12-20', 3); await expect(page.getByRole('dialog')).toContainText('tiene que salir después'); await expect(page.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  await fechas(page, '2026-12-27', '2027-01-10', 3); await expect(page.getByRole('dialog')).toContainText('caben 7: dom 27-12, mar 29-12, jue 31-12, sáb 2-1, lun 4-1, mié 6-1 y vie 8-1.'); await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(franja(page)).toContainText('caben 7 shorts: 3 del vídeo y 0 sueltos listos. Faltan 4 sueltos: sáb 2-1, lun 4-1, mié 6-1 y vie 8-1.'); await page.reload(); await expect(franja(page)).toContainText('Faltan 4 sueltos');
  await franja(page).getByRole('button', { name: 'Pedir ideas' }).click(); const e = page.locator('.t-encargo'); await expect(e).toContainText('Ideas para 4 shorts sueltos'); await expect(e).toContainText('Propón 8 para que elija 4'); await expect(page.locator('.senda')).toHaveCount(3); await expect(e).toBeInViewport(); expect(mundo.llamadas()).toHaveLength(0);
  await ciclo(page, '2026-12-27', '2027-01-10', 6); await expect(franja(page)).toContainText('Falta 1 suelto: vie 8-1.'); await franja(page).getByRole('button', { name: 'Pedir ideas' }).click(); await expect(e).toHaveCount(1); await expect(e).toContainText('Ideas para 1 short suelto');
  await ciclo(page, '2026-12-27', '2027-01-10', 7); await expect(franja(page)).toContainText('No te falta ninguno'); await expect(franja(page).getByRole('button', { name: 'Pedir ideas' })).toHaveCount(0);
});

test('de la idea al guion corto, sin pizarra ni carpeta, y con las redes marcadas', async ({ mundo, page, pizarra }) => {
  await hoyEs(page, '2026-12-23'); await page.reload(); await aShorts(page); await ciclo(page); const disco = fs.readdirSync(mundo.disco), ideas = await conIdeas(page);
  expect(Object.keys(mundo.foto()).filter(f => /^Ideas\/Shorts\/\d{4}-\d\d-\d\d Ideas de prueba\.md$/.test(f))).toHaveLength(1); const l = mundo.llamadas()[0]; expect(l.texto).toContain('Botas de Decathlon'); expect(l.texto).toContain('a quién se lo mandarías'); expect(l.args[l.args.indexOf('--system-prompt') + 1]).toContain('pizarra de shorts sueltos'); await expect(chat(page)).not.toContainText('Puede estar viejo');
  await ideas.getByRole('button', { name: 'Aprobar' }).first().click(); await expect(ideas.getByRole('button', { name: 'Convertir en vídeo' })).toHaveCount(0); mundo.modo('guion'); await ideas.getByRole('button', { name: 'Hacer guion' }).click(); await adelante(page, 2);
  expect(mundo.llamadas()[2].texto).toContain('De 3 a 6 tomas en vertical'); const nota = Object.keys(mundo.foto()).find(f => f.startsWith('Guiones/Shorts/')); expect(mundo.nota(nota)).toContain('tipo: short'); expect(fs.readdirSync(mundo.disco)).toEqual(disco);
  const g = guion(page); await expect(franja(page)).toContainText('Faltan 4'); await expect(g.locator('.redes')).toHaveCount(0); await g.getByRole('button', { name: 'Aprobar' }).click(); await expect(franja(page)).toContainText('1 suelto listo. Faltan 3 sueltos: lun 4-1, mié 6-1 y vie 8-1.');
  for (const r of ['YouTube', 'TikTok']) await g.getByRole('button', { name: r }).click(); await expect(g.getByRole('button', { name: 'TikTok · mié 23-12' })).toHaveAttribute('aria-pressed', 'true'); await expect(g.getByRole('button', { name: 'Instagram' })).toHaveAttribute('aria-pressed', 'false');
  await g.getByRole('button', { name: /TikTok/ }).click(); await guardado(page); expect(mundo.guardada('shorts').tarjetas.find(t => t.tipo === 'short').publicado).toEqual({ youtube: '2026-12-23' }); await page.reload(); await expect(guion(page).getByRole('button', { name: 'YouTube · mié 23-12' })).toBeVisible();
});

test('un short corregido sustituye al que corrige: no cuenta dos veces', async ({ mundo, page, pizarra }) => {
  await hoyEs(page, '2026-12-23'); await page.reload(); await aShorts(page); await ciclo(page); const ideas = await conIdeas(page); await ideas.getByRole('button', { name: 'Aprobar' }).first().click(); mundo.modo('guion'); await ideas.getByRole('button', { name: 'Hacer guion' }).click(); await adelante(page, 2);
  await guion(page).getByRole('button', { name: 'Aprobar' }).click(); mundo.modo('revision'); await guion(page).getByRole('button', { name: /espectador/ }).click(); await adelante(page, 3); const r = page.getByRole('article', { name: /Revisión de prueba/ }); await r.getByRole('button', { name: 'Aprobar' }).click(); mundo.modo('guion'); await r.getByRole('button', { name: 'Corregir el guion' }).click(); await adelante(page, 4);
  expect(mundo.llamadas().at(-1).texto + mundo.llamadas().at(-2).texto).toContain('De 3 a 6 tomas en vertical'); await expect(franja(page)).toContainText('Faltan 3'); await page.locator('.t-resultado.sel').getByRole('button', { name: 'Aprobar' }).click(); await expect(franja(page)).toContainText('1 suelto listo. Faltan 3');
});

test('al pedir más ideas, Claude sabe las que ya te dio', async ({ mundo, page, pizarra }) => {
  await hoyEs(page, '2026-12-23'); await page.reload(); await aShorts(page); await ciclo(page); const ideas = await conIdeas(page); await ideas.getByRole('button', { name: 'Descartar' }).first().click(); await guardado(page); await franja(page).getByRole('button', { name: 'Pedir ideas' }).click(); await expect(page.locator('.t-encargo')).toHaveCount(2); await expect(page.locator('.senda')).toHaveCount(7);
  await chat(page).getByRole('button', { name: 'Mira mi pizarra' }).click(); await expect.poll(() => mundo.llamadas().length).toBe(3); expect(mundo.llamadas()[2].texto).toContain('- Uno (descartada)'); expect(mundo.llamadas()[2].texto).toContain('- Dos (sin decidir)'); expect(mundo.llamadas()[0].texto).not.toContain('ideas_ya_propuestas');
});

test('los días que pasan ya no se cuentan, y al acabar propone el ciclo siguiente', async ({ mundo, page, pizarra }) => {
  await hoyEs(page, '2027-01-05'); await page.reload(); await aShorts(page); await ciclo(page); await expect(franja(page)).toContainText('Faltan 2 sueltos: mié 6-1 y vie 8-1.');
  await hoyEs(page, '2027-01-10'); await page.reload(); await expect(franja(page)).toContainText('Ya ha llegado el dom 10-1'); await franja(page).getByRole('button', { name: 'Poner las siguientes' }).click(); await expect(page.getByLabel('Último vídeo largo')).toHaveValue('2027-01-10'); await expect(page.getByLabel('Siguiente')).toHaveValue('2027-01-24');
});

test('el suelto que propone un guion largo se lleva a Shorts una sola vez', async ({ mundo, page, pizarra }) => {
  mundo.modo('guion'); await pizarra.t('res-1').getByRole('button', { name: 'Hacer guion' }).click(); await adelante(page, 2); await guion(page).getByRole('button', { name: 'Aprobar' }).click(); await expect(guion(page).locator('.redes')).toHaveCount(0);
  await guion(page).getByRole('button', { name: /Llevar su short suelto/ }).click(); await expect(titulo(page)).toContainText('Shorts'); await expect(page.locator('.t-encargo')).toContainText('Short suelto de:'); await expect(page.locator('.t-encargo')).toBeInViewport(); await adelante(page, 1); const t = mundo.llamadas()[2].texto; expect(t).toContain('## Gancho'); expect(t).toContain('De 3 a 6 tomas en vertical'); expect(mundo.guardada('shorts').tarjetas.find(x => x.clase === 'resultado').tipo).toBe('short');
  await irA(page, 'Ideas'); await guion(page).getByRole('button', { name: /Llevar su short suelto/ }).click(); await expect(titulo(page)).toContainText('Shorts'); await expect(page.locator('.t-encargo')).toHaveCount(1); await expect(page.locator('.t-material')).toHaveCount(3);
});

test('dar de alta un vídeo ya grabado', async ({ mundo, page, pizarra }) => {
  const antes = mundo.foto(), nuevo = async (mes, tema) => { await titulo(page).getByRole('button').click(); await page.getByRole('button', { name: 'Nuevo vídeo' }).click(); await page.getByLabel('Mes de grabación').fill(mes); await page.getByLabel('Tema').fill(tema); await page.getByRole('button', { name: 'Crear el vídeo' }).click(); await expect(titulo(page)).toHaveText(`Canal de prueba · ${mes} ${tema}`); };
  await nuevo('2026-10', 'Circo de Gavarnie'); expect(mundo.nota('Vídeos/Circo de Gavarnie.md')).toContain('estado: grabado'); expect(fs.existsSync(path.join(mundo.disco, '2026-10 Circo de Gavarnie', '01 Brutos'))).toBe(true); await expect(page.locator('.t-material')).toContainText('Circo de Gavarnie'); await expect(page.locator('.t-receta')).toHaveCount(2);
  await nuevo('2026-03', 'Portugal'); await expect(page.locator('.marcha .ahora')).toHaveText('Grabado'); expect(fs.existsSync(path.join(mundo.disco, '2026-03 Portugal/01 Brutos/dia 1/a.mp4'))).toBe(true); for (const f of Object.keys(antes)) expect(mundo.nota(f)).toBe(antes[f]);
});

test('fechas imposibles no se guardan, y otra ventana se entera de las nuevas', async ({ mundo, page, pizarra, request, context }) => {
  await aShorts(page); const de = async d => (await request.post(pizarra.url + 'api/ciclo/prueba', { data: d })).status(), bien = { ultimo: '2026-12-27', siguiente: '2027-01-10', deVideo: 3 };
  for (const mal of [{ siguiente: '2026-12-27' }, { siguiente: '2027-06-01' }, { ultimo: '2026-02-30' }, { ultimo: 'ayer' }, { deVideo: -1 }, { deVideo: 1.5 }, { deVideo: '3' }]) expect(await de({ ...bien, ...mal })).toBe(400); expect(mundo.guardada('shorts').ciclo).toBeUndefined();
  const otra = await context.newPage(); await otra.goto(pizarra.url); await expect(titulo(otra)).toContainText('Shorts'); expect(await de(bien)).toBe(200); for (const p of [page, otra]) await expect(franja(p)).toContainText('caben 7 shorts');
  await page.locator('.t-material').first().click(); await page.keyboard.press('Delete'); await guardado(page); expect(mundo.guardada('shorts').ciclo).toEqual(bien);
});
