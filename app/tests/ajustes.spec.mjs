// Los ajustes de quien usa la app: la primera vez se piden, luego se cambian desde la pizarra, y Claude sabe cómo se llama.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from './base.mjs';
import { conAutor, ponAutor } from '../servidor/autor.mjs';
import { dondeBeagu } from '../servidor/beagu.mjs';

const lee = f => JSON.parse(fs.readFileSync(f, 'utf8'));
test('recién instalada, pide los ajustes, crea las carpetas y abre la pizarra', async ({ mundo, page }) => {
  const suyo = path.join(dondeBeagu(), 'servidor', 'ajustes.cjs'), hay = fs.existsSync(suyo); mundo.ponBeagu(); if (hay) fs.copyFileSync(suyo, path.join(mundo.beagu, 'servidor', 'ajustes.cjs'));
  const canales = path.join(mundo.datos, 'canales.json'), casa = path.join(mundo.raiz, 'casa'), mal = []; fs.rmSync(canales); fs.mkdirSync(casa); page.on('pageerror', e => mal.push(e.message));
  const { url } = await mundo.arranca({ USERPROFILE: casa, VORTEX_AJUSTES: '' }); await page.goto(url); await expect(page.getByRole('heading', { name: 'Prepara Vortex Factory' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Carpeta de las notas' })).toHaveValue(path.join(casa, 'Documents', 'Vortex Factory', 'Notas')); await expect(page.getByLabel('Nombre del canal')).toHaveValue(''); // nada de nadie
  await page.getByLabel('Nombre del canal').fill('Monte y Río'); await page.getByLabel('Tu nombre').fill('Ana'); await page.getByLabel('Tu usuario').fill('monteyrio');
  await page.getByRole('textbox', { name: 'Carpeta de la música (opcional)' }).fill(path.join(casa, 'no está')); await page.getByRole('button', { name: 'Empezar' }).click(); await expect(page.getByRole('alert')).toContainText('No encuentro la carpeta de la música'); expect(fs.existsSync(canales)).toBe(false);
  await page.getByRole('textbox', { name: 'Carpeta de la música (opcional)' }).fill(''); await page.getByRole('button', { name: 'Empezar' }).click(); await expect(page.getByRole('button', { name: /Monte y Río · Ideas/ })).toBeVisible();
  expect(lee(canales)).toEqual([{ id: 'monte-y-rio', nombre: 'Monte y Río', notas: path.join(casa, 'Documents', 'Vortex Factory', 'Notas'), videos: path.join(casa, 'Videos', 'Vortex Factory'), autor: 'Ana' }]);
  for (const d of ['Documents/Vortex Factory/Notas', 'Videos/Vortex Factory']) expect(fs.statSync(path.join(casa, d)).isDirectory()).toBe(true);
  if (hay) expect(lee(path.join(mundo.beagu, 'ajustes.json'))).toEqual({ autor: 'Ana', canal: 'Monte y Río', carpetaVideos: path.join(casa, 'Videos', 'Vortex Factory'), marca: { principal: { nombre: 'Monte y Río', usuario: '@monteyrio' } } });
  // encuentra un primer encargo ya unido a la nota de su canal y las recetas generales, que son suyas
  await expect(page.locator('.tarjeta')).toHaveCount(3); await expect(page.locator('.tarjeta', { hasText: 'Dame 5 ideas de vídeo' })).toBeVisible(); const notas = path.join(casa, 'Documents', 'Vortex Factory', 'Notas');
  expect(fs.readdirSync(path.join(notas, 'Recetas')).sort()).toEqual(['Espectador impaciente.md', 'Guion a mi manera.md', 'Guion de short.md', 'Ideas de shorts.md', 'Ideas desde mis datos.md']); expect(fs.readFileSync(path.join(notas, 'Mi canal.md'), 'utf8')).toContain('**Se llama:** Monte y Río');
  // sin Obsidian, la nota se guarda igual y se enseña en su carpeta
  await page.locator('.tarjeta[data-id="m-1"] h3').dblclick(); await expect(page.getByRole('button', { name: 'Ver en su carpeta' })).toBeVisible(); await expect(page.getByText('Obsidian')).toHaveCount(0); await page.getByRole('button', { name: 'Cerrar' }).click();
  // luego se cambian desde la pizarra, sin perder lo que no se toca
  await page.getByRole('button', { name: 'Ajustes' }).click(); const v = page.getByRole('dialog', { name: 'Ajustes' }); await v.getByLabel('Nombre del canal').fill('Monte'); await v.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('button', { name: /Monte · Ideas/ })).toBeVisible(); expect(lee(canales)[0]).toMatchObject({ id: 'monte-y-rio', nombre: 'Monte', autor: 'Ana' }); if (hay) expect(lee(path.join(mundo.beagu, 'ajustes.json')).marca.principal).toEqual({ nombre: 'Monte', usuario: '@monteyrio' });
  expect(mal).toEqual([]);
});
test('a Claude se le dice el nombre de los ajustes; sin nombre, «el usuario»', async ({ mundo, page }) => {
  const f = path.join(mundo.datos, 'canales.json'), c = lee(f); fs.writeFileSync(f, JSON.stringify([{ ...c[0], autor: 'Ana' }])); const { url } = await mundo.arranca(); await page.goto(url);
  const caja = page.getByLabel('Escribe a Claude'); await caja.fill('¿Qué tal?'); await caja.press('Enter'); await expect.poll(() => mundo.llamadas().length).toBeGreaterThan(0);
  const dicho = JSON.stringify(mundo.llamadas()); expect(dicho).toContain('Ana te escribe en el chat'); expect(dicho).not.toContain('{{autor}}');
  ponAutor(''); expect(conAutor({ a: ['{{autor}} dice que sí. La voz de {{autor}} y lo que gusta a {{autor}}.'] })).toEqual({ a: ['El usuario dice que sí. La voz del usuario y lo que gusta al usuario.'] });
});
