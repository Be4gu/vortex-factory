import { test, expect } from './base.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { apartado, enlaces } from '../comun/estudio.mjs';
import { cortesDe, frasesDe, habla, momentos, picos, ritmo } from '../servidor/estudia.mjs';
import { renuevaRecetas } from '../servidor/notas.mjs';
import { RECETAS } from '../comun/beagu.mjs';

const hayFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0, chat = p => p.locator('.chat'), YT = { PIZARRA_YTDLP: path.join(import.meta.dirname, 'ytdlp-falso.mjs') }, A = 'https://www.youtube.com/watch?v=alaska00000', B = 'https://youtu.be/corto000000?si=x';
const bajados = mundo => { try { return fs.readdirSync(path.join(mundo.datos, 'prueba', 'estudios'), { recursive: true }); } catch { return []; } }, pide = async (page, t, boton) => { await page.getByRole('button', { name: 'Aprender de vídeos' }).click(); await page.getByLabel('Enlaces de YouTube').fill(t); await page.getByRole('dialog').getByRole('button', { name: boton }).click(); };

test('se pegan los enlaces, queda un informe y no queda ningún vídeo', async ({ mundo, page }) => {
  test.skip(!hayFfmpeg, 'hace falta ffmpeg'); test.setTimeout(60000); mundo.graba('2026-03 Portugal'); const antes = mundo.foto(), beagu = mundo.enBeagu(), { url } = await mundo.arranca(YT); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5);
  await page.getByRole('button', { name: 'Aprender de vídeos' }).click(); const d = page.getByRole('dialog'); await d.getByLabel('Enlaces de YouTube').fill('https://vimeo.com/1'); await expect(d.getByRole('alert')).toContainText('No veo ningún enlace'); await expect(d.getByRole('button', { name: 'Estudiar' })).toBeDisabled(); await d.getByRole('button', { name: 'Cerrar' }).click();
  await pide(page, `${A}\n${B}`, 'Estudiar 2 vídeos'); await expect(chat(page)).toContainText('Corta antes.', { timeout: 40000 }); expect(bajados(mundo)).toEqual([]); expect(mundo.enBeagu()).toEqual(beagu);
  const l = mundo.llamadas(); expect(l.map(x => x.fase)).toEqual(['ficha', 'ficha', 'junto']); expect(l[0].imagenes).toBe(1); for (const x of ['24 s', 'hoy duermo sin tienda', '0:14–0:15', 'En qué fijarse']) expect(l[0].texto.replace('Dura 0:24', '24 s')).toContain(x); expect(l[0].texto).toMatch(/4 planos/); expect(l[2].texto).toContain('Empieza con el frío'); expect(l[0].args[l[0].args.indexOf('--tools') + 1]).toBe('');
  const ahora = mundo.foto(), nuevas = Object.keys(ahora).filter(f => !(f in antes)); expect(nuevas.sort()).toEqual([expect.stringMatching(/^Estudios\/\d{4}-\d\d-\d\d Cómo edita la prueba\.md$/), 'Recetas/Aprender de otros vídeos.md']); for (const f of Object.keys(antes)) expect(ahora[f]).toBe(antes[f]);
  const n = fs.readFileSync(path.join(mundo.notas, nuevas.sort()[0]), 'utf8'); expect(n).toContain('tipo: estudio'); expect(apartado(n, 'Para mis shorts')).toBe('1. Un plano nuevo cada 2 segundos.'); expect(n).toContain('[0:14](https://youtu.be/alaska00000?t=14)'); expect(n).toContain('Tres días en Alaska sin tienda'); expect(n).toContain('| 0:24 |');
});

test('lo aprobado se usa al pedir shorts; lo que no, no', async ({ mundo, page }) => {
  test.skip(!hayFfmpeg, 'hace falta ffmpeg'); test.setTimeout(60000); mundo.graba('2026-03 Portugal'); mundo.escribe('Recetas/Ideas de shorts.md', '---\ntipo: receta\n---\n\n# Ideas de shorts\n\nCortos'); const { url } = await mundo.arranca(YT); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await pide(page, A, 'Estudiar'); const r = page.locator('.t-resultado', { hasText: 'Cómo edita la prueba' }); await expect(r).toBeVisible({ timeout: 40000 }); await expect(page.locator('.guardado')).toHaveText('Guardado');
  const aprende = () => mundo.llamadas().filter(x => x.fase === 'entender').at(-1).texto, f = path.join(mundo.datos, 'prueba', 'shorts.json'); fs.writeFileSync(f, JSON.stringify({ version: 1, vista: { x: 60, y: 60, z: .8 }, tarjetas: [{ id: 'e', clase: 'encargo', titulo: 'Ideas', texto: '', x: 400, y: 0, w: 320 }, { id: 'c', clase: 'receta', nota: 'Recetas/Ideas de shorts.md', x: 0, y: 0, w: 320 }], flechas: [['c', 'e']] }));
  const mira = async n => { await page.request.post(`${url}api/charla/prueba/shorts/mira`, { data: { encargo: 'e' } }); await expect.poll(() => mundo.llamadas().filter(x => x.fase === 'entender').length).toBe(n); await expect.poll(async () => (await (await page.request.get(`${url}api/charla/prueba/shorts`)).json()).trabajo).toBe(null); };
  await mira(1); expect(aprende()).not.toContain('Un plano nuevo cada 2 segundos'); await r.getByRole('button', { name: 'Aprobar' }).click(); await expect(r).toContainText('En uso'); await expect(page.locator('.guardado')).toHaveText('Guardado'); await mira(2); expect(aprende()).toContain('Un plano nuevo cada 2 segundos'); expect(aprende()).not.toContain('Graba las manos'); expect(aprende()).toContain('mandan esas');
});

test('si un vídeo no se puede bajar, sigue con los demás; si YouTube rechaza una vía, prueba otra; y parar borra lo que había', async ({ mundo, page }) => {
  test.skip(!hayFfmpeg, 'hace falta ffmpeg'); test.setTimeout(90000); mundo.graba('2026-03 Portugal'); const { url } = await mundo.arranca({ ...YT, PIZARRA_403: '1' }); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await pide(page, `https://youtu.be/privado0000 ${A}`, 'Estudiar 2 vídeos'); await expect(chat(page)).toContainText('privado0000: no está disponible para todo el mundo', { timeout: 40000 }); expect(mundo.llamadas().map(x => x.fase)).toEqual(['ficha', 'junto']); expect(bajados(mundo)).toEqual([]);
  await pide(page, 'https://youtu.be/privado0000', 'Estudiar'); await expect(chat(page).locator('.mal')).toContainText('no está disponible', { timeout: 20000 }); expect(mundo.llamadas()).toHaveLength(2);
});

test('parar a mitad de la descarga no deja nada', async ({ mundo, page }) => {
  mundo.graba('2026-03 Portugal'); const { url } = await mundo.arranca({ ...YT, PIZARRA_LENTO: '1' }); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await pide(page, A, 'Estudiar'); await expect(chat(page)).toContainText('Bajándolo: 3 %', { timeout: 15000 }); expect(bajados(mundo).some(f => f.endsWith('.part'))).toBe(true); await page.getByRole('button', { name: 'Parar' }).first().click(); await expect(chat(page)).toContainText('Parado'); await expect.poll(() => bajados(mundo)).toEqual([]); expect(mundo.llamadas()).toHaveLength(0);
});

test('reconoce los enlaces y cuenta bien', () => {
  expect(enlaces(`mira https://www.youtube.com/watch?app=x&v=abcdefghijk&t=3s y https://youtu.be/abcdefghijk, https://youtube.com/shorts/ABCDEFGHI_- y https://www.youtube.com/@canal`)).toEqual(['abcdefghijk', 'ABCDEFGHI_-']); expect(enlaces('https://youtu.be/abc; rm -rf')).toEqual([]);
  expect(cortesDe([[0, 1], [1, .05], [2, .5], [2.1, .9], [5, .16]])).toEqual([2, 5]); const r = ritmo([2, 5, 40], 100); expect(r.planos.map(p => p.dur)).toEqual([2, 3, 35, 60]); expect(r.partes[0]).toMatchObject({ de: 0, a: 5, cortes: 1 });
  const f = frasesDe({ events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'uno dos' }] }, { tStartMs: 20000, dDurationMs: 1000, segs: [{ utf8: '[Música]' }] }] }); expect(habla(f, 30)).toMatchObject({ palabras: 2, porMinuto: 4, musica: [20] }); expect(habla(f, 30).callado[0][0]).toBeCloseTo(1.9);
  expect(picos([{ start_time: 0, end_time: 1, value: 1 }, ...Array.from({ length: 99 }, (_, i) => ({ start_time: i + 1, end_time: i + 2, value: i === 49 ? 1 : .3 }))], 100)).toEqual([{ t: 50, a: 51, v: 1 }]); expect(picos(null, 100)).toEqual([]); expect(momentos(20, [], [], true)).toHaveLength(1); expect(momentos(600, r.planos, [{ t: 50, a: 51 }], false).map(m => m[1].length)).toEqual([36, 24, 9]);
  expect(apartado('# T\n\n## Al grabar\r\n1. Uno\r\n\n### Más\nDos\n\n## Otro\nNo', 'Al grabar')).toBe('1. Uno\n\n### Más\nDos'); expect(apartado('# T', 'Al grabar')).toBe('');
});

test('las recetas de fábrica se ponen al día solo si el usuario no las ha tocado', async ({ mundo }) => {
  const dir = path.join(import.meta.dirname, '..', 'recetas'), R = path.join(mundo.notas, 'Recetas'), copias = path.join(mundo.raiz, 'copias'), nueva = fs.readFileSync(path.join(dir, 'corto.md'), 'utf8').replace(/\r/g, ''), vieja = spawnSync('git', ['show', '330f731:app/recetas/corto.md'], { cwd: dir, encoding: 'utf8' }).stdout.replace(/\r/g, ''); test.skip(!vieja, 'hace falta la historia'); fs.mkdirSync(R, { recursive: true }); const f = path.join(R, `${RECETAS.corto}.md`);
  fs.writeFileSync(f, vieja.replace('{{hoy}}', '2026-12-24')); expect(await renuevaRecetas(mundo.notas, RECETAS, dir, copias)).toEqual([RECETAS.corto]); expect(fs.readFileSync(f, 'utf8').replace(/actualizado: .*/, '')).toBe(nueva.replace(/actualizado: .*/, '')); expect(fs.readdirSync(copias)).toHaveLength(1); expect(await renuevaRecetas(mundo.notas, RECETAS, dir, copias)).toEqual([]);
  fs.writeFileSync(f, vieja + '\n11. Mía.'); expect(await renuevaRecetas(mundo.notas, RECETAS, dir, copias)).toEqual([]); expect(fs.readFileSync(f, 'utf8')).toContain('11. Mía.');
});
