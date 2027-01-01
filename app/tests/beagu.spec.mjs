import { test, expect } from './base.mjs';
import { dondeBeagu } from '../servidor/beagu.mjs';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const chat = p => p.locator('.chat'), franja = p => p.locator('.franja'), guardado = p => expect(p.locator('.guardado')).toHaveText('Guardado');
const adelante = async (p, n) => { await chat(p).getByRole('button', { name: 'Adelante' }).click(); await expect(p.locator('.t-resultado')).toHaveCount(n); await guardado(p); };
const alVolver = p => p.evaluate(() => window.dispatchEvent(new Event('focus'))), VIDEO = '2026-03 Portugal';
/** espera a que la franja diga algo, volviendo a la ventana como haría cualquiera */
const dice = (page, t) => expect(async () => { await alVolver(page); await expect(franja(page)).toContainText(t, { timeout: 1700 }); }).toPass({ timeout: 15000 });
const abre = async (mundo, page, { env, video = VIDEO } = {}) => {
  const { url } = await mundo.arranca(env); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  await page.locator('.suelta', { hasText: video }).getByRole('button', { name: 'Crear pizarra' }).click(); await expect(page.getByRole('heading', { level: 1 })).toContainText(video); return url;
};
const id = page => page.evaluate(() => localStorage.getItem('ultima')), alli = m => m.getByText('En Brutos', { exact: true });
const conRepaso = async (mundo, page) => { mundo.modo('repaso'); await franja(page).getByRole('button', { name: 'Qué tengo y qué me falta' }).click(); await adelante(page, 1); };
const conMontaje = async (mundo, page, modo = '') => { mundo.modo(modo); await franja(page).getByRole('button', { name: 'Hacer el guion de montaje' }).click(); await adelante(page, 1); const m = page.locator('.t-resultado'); await m.getByRole('button', { name: 'Aprobar' }).click(); return m; };

test('lo grabado se añade como material, se lee y llega a Claude sin lo privado', async ({ mundo, page }) => {
  mundo.graba(VIDEO); const antes = mundo.enBeagu(), notas = mundo.foto(), { url } = await mundo.arranca(); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await page.waitForTimeout(1200);
  await page.getByRole('button', { name: '+ Material' }).click(); const d = page.getByRole('dialog'); await expect(d.locator('h3').first()).toHaveText('Lo grabado, en Brutos'); await d.getByRole('button', { name: /Portugal/ }).click();
  const g = page.getByRole('article', { name: `Lo grabado: ${VIDEO}` }); await expect(g).toContainText('3 brutos, 1 min.'); await expect(g).toContainText('Grabado el 3-11-2026'); await expect(g.locator('.fotos img')).toHaveCount(4); await expect.poll(() => g.locator('img').first().evaluate(i => i.naturalWidth)).toBeGreaterThan(0);
  await g.locator('h3').dblclick(); await expect(d).toContainText('Me jodería darme la vuelta.'); await expect(d).toContainText('★ favorito'); await expect(d).toContainText('No se lo paso a Claude'); await expect(d).not.toContainText('WhatsApp');
  await d.getByLabel('Buscar en lo que dices').fill('jodéria'); await expect(d.locator('.plano')).toHaveCount(1); await d.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: '+ Encargo' }).click(); await page.getByLabel('Qué pides').fill('Qué pasa en esta salida'); await page.getByRole('button', { name: 'Guardar', exact: true }).click(); await guardado(page);
  const p = mundo.guardada(), e = p.tarjetas.find(t => t.clase === 'encargo' && t.titulo.startsWith('Qué pasa')), m = p.tarjetas.find(t => t.nota === `beagu:${VIDEO}`); expect(m.clase).toBe('material');
  fs.writeFileSync(path.join(mundo.datos, 'prueba', 'ideas.json'), JSON.stringify({ ...p, flechas: [...p.flechas, [m.id, e.id]] })); await page.reload(); await chat(page).getByRole('button', { name: 'Mira mi pizarra' }).click();
  await expect(chat(page)).toContainText(`Uso: Lo grabado de «${VIDEO}»`); const { texto } = mundo.llamadas()[0]; expect(texto).toContain('101@120 camara ★ 0:12–0:30 (18 s): Me jodería darme la vuelta. Vamos a ello.'); expect(texto).toContain('puede ser algo privado: no lo uses'); expect(texto).not.toContain('hermana');
  expect(mundo.enBeagu()).toEqual(antes); expect(mundo.foto()).toEqual(notas);
});

test('la franja dice qué toca en cada momento', async ({ mundo, page }) => {
  test.setTimeout(90000); mundo.ponBeagu(); fs.writeFileSync(path.join(mundo.disco, VIDEO, '01 Brutos', 'suelto.mp4'), 'x'); await abre(mundo, page); await dice(page, 'Hay 1 bruto sin separar'); await expect(franja(page).getByRole('button', { name: 'Abrir Brutos' })).toBeVisible();
  fs.rmSync(path.join(mundo.disco, VIDEO, '01 Brutos', 'suelto.mp4')); const sinVoz = [{ id: '101@0', clip: 'VID_101.mp4', corto: '101', de: 0, a: 60, tipo: 'camara', mini: 0, frases: [], sinVoz: true }];
  const d = mundo.graba(VIDEO, { planos: sinVoz, sinTranscribir: ['VID_101.mp4'] }); await dice(page, 'Falta escucharlos'); await expect(franja(page).getByRole('button', { name: 'Qué tengo' })).toHaveCount(0);
  mundo.graba(VIDEO, { sinTranscribir: ['VID_102.mp4'] }); await dice(page, 'Ya sé lo que has grabado, menos 1 bruto sin escuchar'); await expect(franja(page).getByRole('button', { name: 'Qué tengo y qué me falta' })).toBeVisible();
  fs.writeFileSync(path.join(mundo.disco, VIDEO, '01 Brutos', 'nuevo.mp4'), 'x'); await dice(page, 'Hay 1 bruto nuevo sin separar'); fs.rmSync(path.join(mundo.disco, VIDEO, '01 Brutos', 'nuevo.mp4'));
  fs.writeFileSync(path.join(d, 'guion.json'), JSON.stringify({ titulo: 'x', ganchos: [{ id: 'A' }, { id: 'B' }], elegido: null })); await dice(page, 'elige allí el gancho'); fs.writeFileSync(path.join(d, 'guion.json'), JSON.stringify({ titulo: 'x', ganchos: [{ id: 'A' }, { id: 'B', titulo: 'El frío' }], elegido: 'B' })); await dice(page, 'con el gancho «El frío»');
  fs.writeFileSync(path.join(mundo.disco, VIDEO, '03 Final', 'v.mp4'), 'x'); await dice(page, 'sin revisar'); const rev = path.join(mundo.beagu, 'medios', 'revisiones'); fs.mkdirSync(rev, { recursive: true });
  fs.writeFileSync(path.join(rev, 'v.mp4.json'), JSON.stringify({ arreglar: 2, mirar: 1 })); await dice(page, '2 cosas que arreglar y 1 que mirar'); fs.writeFileSync(path.join(rev, 'v.mp4.json'), JSON.stringify({ arreglar: 0, mirar: 0 })); await dice(page, 'Toca publicarlo');
  await page.getByRole('button', { name: 'Marcar publicado' }).click(); await expect(franja(page)).toHaveCount(0);
});

test('el repaso compara el guion aprobado con lo grabado, y crea su receta una sola vez', async ({ mundo, page }) => {
  mundo.graba(VIDEO); const antes = mundo.enBeagu(), notas = mundo.foto(); await abre(mundo, page); await dice(page, 'Ya sé lo que has grabado'); expect(Object.keys(mundo.foto())).toEqual(Object.keys(notas)); // hasta que hace falta, en Obsidian no hay nada nuevo
  await page.getByRole('button', { name: '+ Encargo' }).click(); await page.getByLabel('Qué pides').fill('Guion de Portugal'); await page.getByRole('button', { name: 'Guardar', exact: true }).click(); await guardado(page); mundo.modo('guion');
  await page.locator('.t-encargo h3').click(); await page.getByRole('button', { name: 'Pedírselo a Claude' }).click(); await adelante(page, 1); await page.locator('.t-resultado').getByRole('button', { name: 'Aprobar' }).click();
  mundo.modo('repaso'); await franja(page).getByRole('button', { name: 'Qué tengo y qué me falta' }).click(); await adelante(page, 2); const t = mundo.llamadas().at(-2).texto; expect(t).toContain('Compara mi guion'); expect(t).toContain('## Gancho'); expect(t).toContain('Me jodería darme la vuelta.'); expect(t).toContain('Cada bloque del guion, con su prueba');
  const rec = 'Recetas/Qué tengo y qué me falta.md'; expect(mundo.nota(rec)).toMatch(/actualizado: \d{4}-\d\d-\d\d/); const r = mundo.guardada(await id(page)).tarjetas.find(x => x.tipo === 'repaso'); expect(r.nota).toContain('Guiones/');
  await expect(franja(page).getByRole('button', { name: 'Ver el repaso' })).toBeVisible(); mundo.escribe(rec, '---\ntipo: receta\n---\n\n# La mía\n'); const rep = page.getByRole('article', { name: /Repaso de prueba/ }); await expect(rep).toContainText('Ha cambiado «Qué tengo y qué me falta»'); await rep.getByRole('button', { name: 'Dejarlo como está' }).click();
  await rep.getByRole('button', { name: 'Aprobar' }).click(); await rep.getByRole('button', { name: 'Hacer el guion de montaje' }).click(); await expect(chat(page).getByRole('button', { name: 'Adelante' })).toBeVisible(); const m = mundo.llamadas().at(-1).texto; expect(m).toContain('Falta el plano de las botas'); expect(m).toContain('## Gancho'); expect(m).toContain('Mis planos favoritos'); await expect(rep.getByRole('button', { name: 'Ver el guion de montaje' })).toHaveCount(1); await expect(page.getByRole('button', { name: 'Hacer el guion de montaje' })).toHaveCount(0);
  expect(mundo.nota(rec)).toContain('La mía'); expect(mundo.enBeagu()).toEqual(antes); for (const f of Object.keys(notas)) expect(mundo.nota(f)).toBe(notas[f]);
  const cajas = await page.locator('.tarjeta').evaluateAll(l => l.map(e => [e.getAttribute('aria-label'), e.getBoundingClientRect().toJSON()])), pisan = []; cajas.forEach(([x, a], i) => cajas.slice(i + 1).forEach(([y, b]) => { if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) pisan.push([x, y]); })); expect(pisan).toEqual([]);
});

test('el guion de montaje se aprueba en la pizarra y se pasa a Beagu Studio solo al pulsar', async ({ mundo, page }) => {
  const d = mundo.graba(VIDEO), antes = mundo.enBeagu(); await abre(mundo, page); await dice(page, 'Ya sé lo que has grabado'); const m = await conMontaje(mundo, page); await expect(m).toContainText('3 ganchos para elegir y 1 bloque'); expect(mundo.enBeagu()).toEqual(antes);
  const nota = mundo.nota(mundo.guardada(await id(page)).tarjetas.find(x => x.tipo === 'montaje').nota); expect(nota).toContain('## Gancho: La duda (18 s)'); expect(nota).toContain('- **101** 0:12–0:30 (18 s): «Me jodería darme la vuelta.»'); expect(nota).toContain('rótulo «9 km · +378 m»'); expect(mundo.llamadas().at(-1).texto).toContain('lleva 9 y 378, que no sale ni de la ruta grabada'); expect(nota).toContain('No saldrán en el vídeo: «9 km · +378 m»'); expect(nota).toContain('encima, 102 desde 0:00 (2 s)'); expect(nota).toContain('Falta mirar el 102.');
  await m.getByRole('button', { name: 'Pasar a Brutos' }).click(); await expect(alli(m)).toBeVisible(); const g = JSON.parse(fs.readFileSync(path.join(d, 'guion.json'), 'utf8')); expect(g.ganchos.map(x => x.titulo)).toEqual(['La duda', 'La llegada', 'La pregunta']);
  await dice(page, 'elige allí el gancho'); await expect(franja(page).getByRole('button', { name: 'Montar el vídeo' })).toBeVisible(); await expect(page.locator('.e-mal')).toHaveCount(0); await guardado(page); await page.reload(); await expect(alli(m)).toBeVisible(); await expect(m.getByRole('button', { name: 'Pasar a Brutos' })).toHaveCount(0); await expect(page.locator('.e-mal')).toHaveCount(0);
});

test('si en Beagu Studio ya hay otro guion de montaje, pregunta y guarda copia', async ({ mundo, page }) => {
  const d = mundo.graba(VIDEO), f = path.join(d, 'guion.json'); await abre(mundo, page); await dice(page, 'Ya sé lo que has grabado'); const m = await conMontaje(mundo, page), viejo = JSON.stringify({ titulo: 'El de antes', ganchos: [], bloques: [] }); fs.writeFileSync(f, viejo);
  await m.getByRole('button', { name: 'Pasar a Brutos' }).click(); await expect(m).toContainText('«El de antes»'); expect(fs.readFileSync(f, 'utf8')).toBe(viejo); await m.getByRole('button', { name: 'Dejar el de allí' }).click(); expect(fs.readFileSync(f, 'utf8')).toBe(viejo);
  await m.getByRole('button', { name: 'Pasar a Brutos' }).click(); await m.getByRole('button', { name: 'Cambiarlo por este' }).click(); await expect(alli(m)).toBeVisible(); expect(JSON.parse(fs.readFileSync(f, 'utf8')).titulo).toBe('La laguna');
  const c = path.join(mundo.datos, 'prueba', 'copias', 'beagu'), l = fs.readdirSync(c); expect(l).toHaveLength(1); expect(fs.readFileSync(path.join(c, l[0]), 'utf8')).toBe(viejo);
});

test('lo que Claude se inventa no pasa: lo corrige o se quita', async ({ mundo, page }) => {
  mundo.graba(VIDEO); await abre(mundo, page); await dice(page, 'Ya sé lo que has grabado'); const m = await conMontaje(mundo, page, 'inventa'); expect(mundo.llamadas().map(l => l.fase)).toEqual(['entender', 'montar', 'montar']); expect(mundo.llamadas()[2].texto).toContain('no encuentro «Esto no lo ha dicho nunca»'); await expect(chat(page)).not.toContainText('He quitado');
  mundo.modo('terco'); await page.getByRole('button', { name: 'Ver todo' }).click(); await page.locator('.t-encargo h3').click(); await page.getByRole('button', { name: 'Pedírselo a Claude' }).click(); await adelante(page, 2); await expect(chat(page)).toContainText('He quitado 2 trozos que no encontraba'); const n = mundo.guardada(await id(page)).tarjetas.filter(x => x.tipo === 'montaje').at(-1).nota; expect(mundo.nota(n)).not.toContain('nunca'); await expect(m.first()).toContainText('Versión anterior');
});

test('un guion de montaje pide lo grabado de un solo vídeo', async ({ mundo, page }) => {
  mundo.graba(VIDEO); await abre(mundo, page); await dice(page, 'Ya sé lo que has grabado'); await franja(page).getByRole('button', { name: 'Hacer el guion de montaje' }).click(); await expect(chat(page).getByRole('button', { name: 'Adelante' })).toBeVisible(); await page.getByRole('article', { name: /^Lo grabado/ }).locator('h3').click(); await page.keyboard.press('Delete'); await expect(page.locator('.aviso')).toContainText('En Brutos sigue igual');
  await chat(page).getByRole('button', { name: 'Adelante' }).click(); await expect(chat(page).locator('.mal')).toContainText('une también a este encargo lo grabado'); await expect(page.locator('.t-resultado')).toHaveCount(0);
});

test('shorts de lo ya grabado, con el bruto y los segundos hasta el guion', async ({ mundo, page }) => {
  mundo.graba(VIDEO); const { url } = await mundo.arranca(); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await page.waitForTimeout(1200); await page.getByRole('heading', { level: 1 }).getByRole('button').click(); await page.getByRole('dialog').getByRole('button', { name: 'Shorts', exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await franja(page).getByRole('button', { name: 'De lo ya grabado' }).click(); await page.getByRole('dialog').getByRole('button', { name: /Portugal/ }).click(); await expect(page.locator('.t-encargo')).toContainText('Shorts de «Portugal»'); await adelante(page, 1); const t = mundo.llamadas()[0].texto; expect(t).toContain('Hasta 4, para que elija 2. Mejor pocas y buenas.'); expect(t).toContain('Solo con lo que hay'); expect(t).toContain('Por fin hemos llegado a la laguna.');
  await page.getByLabel('Escribe a Claude').fill('¿Dónde hablo de la laguna?'); await page.keyboard.press('Enter'); await expect.poll(() => mundo.llamadas().at(-1).fase).toBe('hablar'); expect(mundo.llamadas().at(-1).texto).toContain('desde el chat no puedes leerlo'); await expect(chat(page).getByRole('button', { name: 'Mira mi pizarra' })).toBeVisible();
  mundo.modo('guion'); await page.locator('.t-resultado').getByRole('button', { name: 'Aprobar' }).first().click(); await page.locator('.t-resultado').getByRole('button', { name: 'Hacer guion' }).click(); await adelante(page, 2); const g = mundo.llamadas().at(-2).texto; expect(g).toContain('Ya está grabado'); expect(g).toContain('101@120'); expect(mundo.guardada('shorts').tarjetas.some(x => x.tipo === 'short')).toBe(true);
  await franja(page).getByRole('button', { name: 'Poner fechas' }).click(); await page.getByLabel('Último vídeo largo').fill('2099-01-04'); await page.getByLabel('Siguiente').fill('2099-01-18'); await page.getByRole('button', { name: 'Guardar', exact: true }).click(); await franja(page).getByRole('button', { name: 'Pedir ideas' }).click(); await guardado(page); // las ideas normales no arrastran lo grabado
  const p = mundo.guardada('shorts'), n = p.tarjetas.find(x => x.titulo?.startsWith('Ideas para')), m = p.tarjetas.find(x => x.nota?.startsWith('beagu:')); expect(p.flechas.some(([a, b]) => a === m.id && b === n.id)).toBe(false); expect(p.flechas.filter(f => f[1] === n.id).length).toBeGreaterThan(1);
});

test('copiar brutos nuevos o marcar favoritos deja desfasado lo que salió de ahí', async ({ mundo, page }) => {
  const d = mundo.graba(VIDEO); await abre(mundo, page); await dice(page, 'Ya sé lo que has grabado'); await conRepaso(mundo, page); await expect(page.locator('.e-mal')).toHaveCount(0);
  const f = path.join(d, 'medidas.json'), o = JSON.parse(fs.readFileSync(f, 'utf8')); o.planos[0].fav = true; fs.writeFileSync(f, JSON.stringify(o)); await expect(async () => { await alVolver(page); await expect(page.locator('.t-resultado')).toContainText(`Ha cambiado «${VIDEO}»`, { timeout: 1700 }); }).toPass({ timeout: 15000 });
});

test('sin Beagu Studio la pizarra es la de siempre, y sin el disco vale lo último que se vio', async ({ mundo, page, context }) => {
  const url = await abre(mundo, page); await expect(page.locator('.marcha .ahora')).toHaveText('Grabado'); await expect(franja(page)).toHaveCount(0); await page.getByRole('button', { name: '+ Material' }).click(); await expect(page.getByRole('dialog')).not.toContainText('Beagu'); expect((await page.request.post(url + 'api/beagu/prueba/abre', { data: {} })).status()).toBe(404); await page.keyboard.press('Escape');
  mundo.graba(VIDEO); await dice(page, 'Ya sé lo que has grabado'); fs.renameSync(mundo.disco, mundo.disco + '-fuera'); await page.waitForTimeout(700); await alVolver(page); await page.waitForTimeout(1800); await page.reload(); await expect(franja(page)).toContainText('Ya sé lo que has grabado');
  fs.renameSync(mundo.disco + '-fuera', mundo.disco); mundo.graba('2026-05 Otro'); fs.writeFileSync(path.join(mundo.beagu, 'medios', 'brutos', '2026-05-otro', 'medidas.json'), JSON.stringify({ nombre: '2026-05 Otro', clips: [{ dur: 3 }] })); // uno que no se puede leer no molesta a los demás
  await dice(page, 'Ya sé lo que has grabado'); await expect.poll(async () => (await (await page.request.get(url + 'api/notas/prueba')).json()).filter(n => n.tipo === 'grabado').length).toBe(1);
  fs.writeFileSync(path.join(mundo.beagu, 'servidor', 'guion.cjs'), 'esto no es código ('); const otra = await mundo.arranca(), p2 = await context.newPage(); await p2.goto(otra.url); await expect(p2.locator('.tarjeta')).toHaveCount(5); await p2.locator('[data-id="largos"]').click(); await p2.keyboard.press('Delete'); await expect.poll(() => mundo.guardada().tarjetas.length).toBe(4); // roto por dentro, y la pizarra sigue
});

test('abre Beagu Studio en Brutos: el que ya está en marcha, o lo arranca', async ({ mundo, page, request }) => {
  mundo.graba(VIDEO); const s = http.createServer((q, r) => r.end(JSON.stringify({ servidor: 'beagu-node' }))); await new Promise(r => s.listen(0, '127.0.0.1', r)); const puerto = String(s.address().port), sale = []; const { url, proceso } = await mundo.arranca({ PIZARRA_BEAGU_PUERTO: puerto }); proceso.stdout.on('data', x => sale.push(String(x)));
  expect((await request.post(url + 'api/beagu/prueba/abre', { data: {} })).ok()).toBe(true); expect(sale.join('')).toContain(`http://localhost:${puerto}/#brutos`); await new Promise(r => s.close(r)); s.closeAllConnections?.();
  expect((await request.post(url + 'api/beagu/prueba/abre', { data: {} })).status()).toBe(404); // sin iniciar.cmd
  fs.writeFileSync(path.join(mundo.beagu, 'falso.mjs'), `import http from 'node:http'; import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(path.join(mundo.raiz, 'arrancado'))}, process.env.BEAGU_SIN_NAVEGADOR || ''); http.createServer((q, r) => r.end('{"servidor":"beagu-node"}')).listen(${puerto}, '127.0.0.1'); setTimeout(() => process.exit(0), 2500);`); fs.writeFileSync(path.join(mundo.beagu, 'iniciar.cmd'), '@echo off\r\nnode "%~dp0falso.mjs"\r\nexit\r\n');
  expect((await request.post(url + 'api/beagu/prueba/abre', { data: {} })).ok()).toBe(true); expect(fs.readFileSync(path.join(mundo.raiz, 'arrancado'), 'utf8')).toBe('1'); await page.waitForTimeout(3000);
});

test('no se sale de las carpetas de Beagu Studio', async ({ mundo, request }) => {
  mundo.graba(VIDEO); fs.writeFileSync(path.join(mundo.beagu, 'medios', 'secreto.jpg'), 'x'); const { url } = await mundo.arranca(), foto = f => request.get(`${url}api/beagu/prueba/foto?f=${encodeURIComponent(f)}`), bien = 'medios/brutos/2026-03-portugal/min/VID_101.mp4/0.jpg'; const r = await foto(bien); expect(r.status()).toBe(200); expect(r.headers()['content-type']).toBe('image/jpeg');
  for (const f of ['medios/secreto.jpg', 'medios/brutos/../secreto.jpg', 'medios/brutos/2026-03-portugal/min/../../../secreto.jpg', bien.replace('VID_101.mp4', '..'), '../../canales.json', '']) expect((await foto(f)).status()).toBe(400); expect((await foto(bien.replace('/0.jpg', '/7.jpg'))).status()).toBe(404);
  expect((await request.post(url + 'api/beagu/prueba/montaje', { data: { id: '../ideas' } })).status()).toBe(400); expect((await request.post(url + 'api/beagu/prueba/montaje', { data: { id: 'no-hay' } })).status()).toBe(404); expect((await request.get(url + 'api/beagu/prueba/grabado?nota=beagu:../x')).status()).toBe(404); expect((await request.post(url + 'api/beagu/prueba/abre', { data: {}, headers: { origin: 'http://otra.web' } })).status()).toBe(403);
});

// El de verdad, con datos inventados: avisa si en Beagu Studio cambia algo de lo que usa la pizarra
const REAL = path.join(dondeBeagu(), 'servidor');
test('con el código de verdad de Beagu Studio', async ({ mundo, page }) => {
  test.skip(!fs.existsSync(path.join(REAL, 'brutos.cjs')), 'Beagu Studio no está en este ordenador'); const S = path.join(mundo.beagu, 'servidor'); fs.mkdirSync(S, { recursive: true }); for (const f of fs.readdirSync(REAL).filter(f => /\.cjs$/.test(f))) fs.copyFileSync(path.join(REAL, f), path.join(S, f));
  const r = createRequire(path.join(S, 'x.cjs')), B = r('./brutos.cjs'), T = r('./transcripciones.cjs'), version = r('./whisper.cjs').VERSION, dir = path.join(mundo.disco, VIDEO, '01 Brutos'); fs.rmSync(path.join(dir, 'dia 1'), { recursive: true });
  const { id: ficha, nombre } = B.fichaDe(dir), CLIPS = [['VID_20261103_100000_101.mp4', 16, .3, [[1, 'Buenas a todos hoy vamos a la laguna.'], [7, 'Me jodería tener que darme la vuelta.']]], ['VID_20261103_110000_102.mp4', 12, 0, []], ['VID_20261103_120000_103.mp4', 20, 0, [[1, 'Por fin hemos llegado a la laguna.'], [9, 'Me dice tu padre que mires el whatsapp.']]]];
  const clips = CLIPS.map(([n, dur, cara, frases]) => {
    const f = path.join(dir, n); fs.writeFileSync(f, 'x' + n); const st = fs.statSync(f), i = T.identidad(f), t = Array.from({ length: dur * 2 }, (_, k) => k / 2), min = t.map((_, k) => k).filter(k => k % 4 === 0), D = path.join(B.dirDe(mundo.beagu, ficha), 'min', n); fs.mkdirSync(D, { recursive: true }); for (const k of min) fs.writeFileSync(path.join(D, `${k}.jpg`), 'x');
    const fr = frases.map(([de, texto]) => { const palabras = texto.split(' ').map((w, k) => ({ texto: w, desde: de + k * .3, hasta: de + k * .3 + .26 })); return { desde: de, hasta: palabras.at(-1).hasta, texto, palabras }; }); T.guardar(T.dirDe(mundo.beagu), i, T.clave(i, { version, idioma: 'es', modelo: 'large-v3' }), { idioma: 'es', modelo: 'large-v3', duracion: dur, desde: 0, frases: fr, voz: fr.map(x => [x.desde, x.hasta]) }, { version });
    return { nombre: n, tam: st.size, mtime: Math.round(st.mtimeMs), w: 2688, h: 1520, fps: 30, audio: true, dur, t, min, cara: t.map(() => cara), mov: t.map(() => .01), esc: t.map(() => .005), nit: t.map(() => 100), luz: t.map(() => 120) };
  });
  B.escribir(path.join(B.dirDe(mundo.beagu, ficha), 'medidas.json'), { version: B.VERSION, nombre, carpeta: dir, fecha: new Date().toISOString(), clips });
  const short = path.join(mundo.raiz, 'short.json'); fs.writeFileSync(short, JSON.stringify({ titulo: 'La laguna', propuesta: { subtitulos: true, tramos: [{ clip: '101', frase: 'Me jodería tener que darme la vuelta.', rotulo: '¿Llego?', encima: [{ plano: '102@0', seg: 2 }] }, { plano: '102@0', seg: 3 }] } }));
  const beagu = (...a) => JSON.parse(execFileSync(process.execPath, [path.join(import.meta.dirname, '..', 'servidor', 'beagu.mjs'), ...a], { encoding: 'utf8' })), c = beagu('corto', mundo.beagu, mundo.disco, VIDEO, short); expect(c.errores).toEqual([]); expect(c.guion.tramos).toHaveLength(2); expect(c.guion.tramos[0].desde).toBeGreaterThan(6); expect(c.guion.apoyo).toHaveLength(1); expect(c.pegados).toEqual([]); expect(c.guion.textos[0].k).toBe(undefined);
  fs.writeFileSync(short, JSON.stringify({ titulo: 'x', propuesta: { tramos: [{ clip: '102', de: 0, a: 3, rotulo: 'Uno' }, { clip: '102', de: 2, a: 5, rotulo: 'Dos' }] } })); const dos = JSON.parse(execFileSync(process.execPath, [path.join(import.meta.dirname, '..', 'servidor', 'beagu.mjs'), 'corto', mundo.beagu, mundo.disco, VIDEO, short], { encoding: 'utf8' })); expect(dos.pegados).toEqual([expect.stringContaining('Los trozos 1 y 2 usan los mismos segundos')]); expect(dos.guion.textos.map(t => [t.desde, t.hasta])).toEqual([[0, 2], [3, 5]]);
   expect(beagu('fotos', mundo.beagu, mundo.disco, VIDEO, '["101","103"]').flat().length).toBeGreaterThan(1);
  // un trozo elegido: se le dice a Claude, sale entero aunque lo olvide, y no cambia lo que el usuario haya quitado allí
  const [tz] = B.trozo(mundo.beagu, ficha, { clip: CLIPS[2][0], de: .8, a: 8.5 }), lee = beagu('lee', mundo.beagu, mundo.disco, VIDEO), G = r('./guion.cjs'); expect(lee.texto).toContain('103@8-85 voz ★ TROZO ELEGIDO (entero)'); expect(lee.texto).toContain('sale siempre, en el sitio que le toque'); expect(lee.resumen).toContain('1 trozo elegido.'); expect(lee.brutos[2].planos.find(p => p.elegido)).toMatchObject({ id: '103@8-85', fav: true, entero: true });
  const prop = { titulo: 'x', ganchos: [{ titulo: 'La duda', tramos: [{ clip: '101', frase: 'Me jodería tener que darme la vuelta.' }] }], bloques: [{ titulo: 'Subida', tramos: [{ clip: '102', de: 0, a: 3 }, { clip: '102', de: 5, a: 8 }] }] }; fs.writeFileSync(short, JSON.stringify({ propuesta: prop })); expect(beagu('prueba', mundo.beagu, mundo.disco, VIDEO, short).pegados).toEqual([]);
  const largo = () => beagu('largo', mundo.beagu, mundo.disco, VIDEO, short, 'A').tramos.map(t => [t.corto, t.trozos]); expect(largo().slice(1)).toEqual([['102', [[0, 3]]], ['102', [[5, 8]]], ['103', [[.8, 8.5]]]]);
  B.trozo(mundo.beagu, ficha, { id: tz.id, quitar: true }); G.guardar(mundo.beagu, ficha, prop); G.editar(mundo.beagu, ficha, { quitar: [{ bloque: 0, tramo: 0, fuera: true }] }); B.trozo(mundo.beagu, ficha, { clip: CLIPS[1][0], de: 9, a: 11 }); expect(largo().slice(1)).toEqual([['102', [[5, 8]]], ['102', [[9, 11]]]]);
  for (const x of B.leerJson(path.join(B.dirDe(mundo.beagu, ficha), 'trozos.json'))) B.trozo(mundo.beagu, ficha, { id: x.id, quitar: true }); fs.rmSync(G.archivo(mundo.beagu, ficha));
  const lista = execFileSync(process.execPath, [path.join(REAL, '..', 'conector', 'server', 'index.js')], { input: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n', encoding: 'utf8', env: { ...process.env, BEAGU_STUDIO_DIR: mundo.raiz } }); for (const h of ['ver_short', 'montar_short', 'crear_short_proyecto', 'crear_animacion']) expect(lista).toContain(`"name":"${h}"`);
  await abre(mundo, page); await dice(page, '3 brutos, 48 s. Ya sé lo que has grabado.'); await franja(page).getByRole('button', { name: 'Hacer el guion de montaje' }).click(); await expect(chat(page).getByRole('button', { name: 'Adelante' })).toBeVisible(); const t = mundo.llamadas()[0].texto; expect(t).toContain('Me jodería tener que darme la vuelta.'); expect(t).toContain('102@0 fijo'); expect(t).toContain('privado: no lo uses'); expect(t).not.toContain('whatsapp');
  await expect(page.locator('.fotos img')).toHaveCount(4); await chat(page).getByRole('button', { name: 'Adelante' }).click(); await expect(page.locator('.t-resultado')).toHaveCount(1); await guardado(page); await expect.poll(async () => mundo.guardada(await id(page)).tarjetas.some(x => x.tipo === 'montaje')).toBe(true); const nota = mundo.nota(mundo.guardada(await id(page)).tarjetas.find(x => x.tipo === 'montaje').nota); expect(nota).toContain('Por fin hemos llegado');
  const m = page.locator('.t-resultado'); await m.getByRole('button', { name: 'Aprobar' }).click(); await m.getByRole('button', { name: 'Pasar a Brutos' }).click(); await expect(alli(m)).toBeVisible(); const g = B.leer(mundo.beagu, ficha).guion; expect(g.ganchos.length).toBeGreaterThan(0); expect(g.ganchos[0].tramos[0].trozos[0]).toHaveLength(2); await dice(page, 'elige allí el gancho'); await expect(page.locator('.e-mal')).toHaveCount(0);
});
