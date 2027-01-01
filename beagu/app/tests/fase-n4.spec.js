// Fase N.4 (04/11/2026): copia ligera (≤1080p) de los vídeos grandes para el editor (la exportación usa el original), espacio que ocupa
// app/medios y borrado de lo que ningún proyecto usa, con confirmación (nunca automático). Motor falso (tests/fixtures/motor-falso.cjs).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, json, nuevaAnimacion } = require('./servidor-simulado');

const APP = path.join(__dirname, '..');
const PUERTO = 47663;
const url = p => `http://127.0.0.1:${PUERTO}${p}`, cab = { 'Content-Type': 'application/json', Origin: url('') };

test.describe('N.4 servidor: copia ligera, uso de medios y borrado', () => {
  test.describe.configure({ mode: 'serial' });
  let S;
  test.beforeAll(async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fn4-')), app = path.join(d, 'app');
    fs.mkdirSync(path.join(app, 'dist'), { recursive: true }); fs.writeFileSync(path.join(app, 'dist', 'index.html'), '<!doctype html>HOLA');
    fs.writeFileSync(path.join(app, 'dist', 'centinela.txt'), 'NO TOCAR');
    const proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: app, BEAGU_PUERTO: String(PUERTO), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') }, windowsHide: true });
    S = { d, app, medios: path.join(app, 'medios'), proc };
    for (let i = 0; i < 100; i++) { try { if ((await fetch(url('/api/estado'))).ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error('El servidor no arranca');
  });
  test.afterAll(() => { try { S.proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(S.d, { recursive: true, force: true }); });
  const subir = async (id, nombre) => { const r = await fetch(url(`/api/medios?id=${id}&nombre=${nombre}&convertir=no`), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Origin: url('') }, body: 'x'.repeat(2000) }); return (await r.json()).archivo; };
  const trabajo = async id => { for (let i = 0; i < 100; i++) { const t = await (await fetch(url('/api/trabajos/' + id))).json(); if (t.estado !== 'en curso') return t; await new Promise(r => setTimeout(r, 100)); } throw new Error('no termina'); };
  const post = (ruta, cuerpo) => fetch(url(ruta), { method: 'POST', headers: cab, body: JSON.stringify(cuerpo) });

  test('un vídeo de 4K tiene su copia ligera; uno de 1080p no hace falta', async () => {
    const grande = await subir('grande4k1', 'grande4k.mp4'), normal = await subir('normal001', 'normal.mp4');
    const t = await trabajo((await (await post('/api/proxy', { archivo: grande })).json()).trabajo);
    expect(t.estado).toBe('listo'); expect(t.resultado.proxy).toBe('medios/grande4k1.proxy.mp4');
    expect(fs.readFileSync(path.join(S.medios, 'grande4k1.proxy.mp4'), 'utf8')).toBe('MP4 LIGERO');
    expect(fs.readFileSync(path.join(S.medios, 'grande4k1.mp4'), 'utf8').length).toBe(2000); // el original sigue intacto
    expect((await trabajo((await (await post('/api/proxy', { archivo: grande })).json()).trabajo)).resultado.cache).toBe(true);
    const n = await trabajo((await (await post('/api/proxy', { archivo: normal })).json()).trabajo);
    expect(n.resultado.proxy).toBeNull(); expect(fs.existsSync(path.join(S.medios, 'normal001.proxy.mp4'))).toBe(false);
  });

  test('uso de medios: lista lo que se puede borrar con su tamaño y no cuenta lo que está a medias', async () => {
    fs.writeFileSync(path.join(S.medios, 'otro.origen.mov'), 'subiendo'); // a medias
    fs.mkdirSync(path.join(S.medios, 'transcripciones'), { recursive: true }); fs.writeFileSync(path.join(S.medios, 'transcripciones', 'a.json'), '{}');
    const u = await (await fetch(url('/api/medios/uso'))).json();
    const nombres = u.archivos.map(a => a.archivo).sort();
    expect(nombres).toEqual(['medios/grande4k1.mp4', 'medios/grande4k1.proxy.mp4', 'medios/normal001.mp4']);
    expect(u.archivos.find(a => a.archivo === 'medios/grande4k1.mp4').bytes).toBe(2000);
    expect(u.otros).toBeGreaterThan(0); expect(u.total).toBe(u.archivos.reduce((n, a) => n + a.bytes, 0) + u.otros);
  });

  test('borrar: solo los archivos de la lista que están en medios/ (nada de otras rutas ni carpetas)', async () => {
    const r = await (await post('/api/medios/borrar', { archivos: ['medios/normal001.mp4', '../dist/centinela.txt', 'medios/../dist/centinela.txt', 'dist/centinela.txt', 'medios/transcripciones/a.json', 'medios/transcripciones', 'medios/otro.origen.mov', 'medios/no-existe.mp4'] })).json();
    expect(r.borrados).toBe(1); expect(r.bytes).toBe(2000); expect(r.fallos).toHaveLength(7);
    expect(fs.existsSync(path.join(S.medios, 'normal001.mp4'))).toBe(false);
    expect(fs.readFileSync(path.join(S.app, 'dist', 'centinela.txt'), 'utf8')).toBe('NO TOCAR');
    expect(fs.existsSync(path.join(S.medios, 'transcripciones', 'a.json'))).toBe(true);
    expect(fs.existsSync(path.join(S.medios, 'otro.origen.mov'))).toBe(true);
    expect(fs.existsSync(path.join(S.medios, 'grande4k1.mp4'))).toBe(true);
  });
});

/* ---------- la app ---------- */
test('N.4 app: el editor reproduce con la copia ligera y la exportación usa el original', async ({ page }) => {
  await page.route(/\/medios\/g1\.proxy\.mp4$/, r => r.fulfill({ status: 200, contentType: 'video/mp4', body: '' }));
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const M = await import('/src/services/media.js'), ed = window.__CS.MODS.motion;
    const doc = { media: [{ id: 'g1', kind: 'video', name: 'g.mp4', w: 3840, h: 2160, dur: 5, file: 'medios/g1.mp4' }, { id: 'p1', kind: 'video', name: 'p.mp4', w: 1920, h: 1080, dur: 5, file: 'medios/p1.mp4' }], layers: [] };
    await M.ensureMedia(doc);
    const L = id => ({ id: 'L' + id, type: 'video', src: id, start: 0, end: 5, from: 0 });
    const fin = n => n.replace(/^.*\/medios\//, 'medios/');
    const enEditor = fin(M.videoEl(L('g1')).src), pequeno = fin(M.videoEl(L('p1')).src);
    M.usarOriginales(true); // empieza una exportación
    const exportando = fin(M.videoEl(L('g1')).src);
    ed.T.setPlaying(false); await new Promise(r => setTimeout(r, 300)); // el editor vuelve a pintar: terminó la exportación
    const despues = fin(M.videoEl(L('g1')).src);
    return { enEditor, pequeno, exportando, despues, proxies: [...M.PROXIES] };
  });
  expect(r.proxies).toEqual([['g1', 'medios/g1.proxy.mp4']]); // el de 1080p no tiene copia
  expect(r.enEditor).toBe('medios/g1.proxy.mp4');
  expect(r.pequeno).toBe('medios/p1.mp4');
  expect(r.exportando).toBe('medios/g1.mp4');
  expect(r.despues).toBe('medios/g1.proxy.mp4');
});

test('N.4 app: al importar un vídeo grande se pide la copia ligera en segundo plano y los clips pasan a usarla', async ({ page }) => {
  const pedidos = [];
  await page.route(/\/api\/estado$/, r => json(r, ESTADO));
  await page.route(/\/api\/proxy$/, r => { pedidos.push(r.request().postDataJSON().archivo); return json(r, { trabajo: 'eeeeeeeeeeee' }, 202); });
  await page.route(/\/api\/trabajos\/eeeeeeeeeeee$/, r => json(r, { id: 'e', estado: 'listo', progreso: 1, resultado: { proxy: 'medios/gg.proxy.mp4' } }));
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const M = await import('/src/services/media.js'), S = await import('/src/services/servidor.js');
    await S.servidorNode(true);
    // un medio grande ya guardado: se pide la copia como al terminar de importar
    const avisos = []; let listo; const espera = new Promise(r => { M.MEDIA_EVENTS.onProxy = id => r(id); }); listo = espera;
    M.URLS.set('gg', 'medios/gg.mp4');
    const L = { id: 'Lg', type: 'video', src: 'gg', start: 0, end: 5, from: 0 };
    const antes = M.videoEl(L).src.split('/').pop();
    M.crearProxyAtras('gg', 'medios/gg.mp4', 'gg.mp4', t => avisos.push(t));
    const id = await Promise.race([listo, new Promise(r => setTimeout(() => r('no'), 3000))]);
    return { antes, id, despues: M.videoEl(L).src.split('/').pop(), avisos };
  });
  expect(r.antes).toBe('gg.mp4');
  expect(r.id).toBe('gg');
  expect(r.despues).toBe('gg.proxy.mp4');
  expect(pedidos).toEqual(['medios/gg.mp4']);
  expect(r.avisos[0]).toContain('copia ligera');
});

test('N.4 app: al abrir un proyecto con vídeos grandes sin copia ligera (los shorts que monta Claude) se hacen solas, de una en una', async ({ page }) => {
  const pedidos = []; let a_la_vez = 0, tope = 0;
  await page.route(/\/api\/estado$/, r => json(r, ESTADO));
  await page.route(/\/medios\/g[12]\.proxy\.mp4$/, r => r.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/proxy$/, r => { const a = r.request().postDataJSON().archivo; pedidos.push(a); tope = Math.max(tope, ++a_la_vez); return json(r, { trabajo: a.includes('g1') ? 'aaaaaaaaaaaa' : 'bbbbbbbbbbbb' }, 202); });
  await page.route(/\/api\/trabajos\/(a|b)+$/, r => { a_la_vez--; return json(r, { estado: 'listo', progreso: 1, resultado: { proxy: `medios/${r.request().url().endsWith('a') ? 'g1' : 'g2'}.proxy.mp4` } }); });
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const M = await import('/src/services/media.js'), v = (id, w, h) => ({ id, kind: 'video', name: id, w, h, dur: 5, file: `medios/${id}.mp4` });
    const doc = { media: [v('g1', 1920, 3414), v('g2', 1920, 3414), v('p1', 1080, 1920)], layers: [] };
    await M.ensureMedia(doc); const L = { id: 'Lg', type: 'video', src: 'g1', start: 0, end: 5, from: 0 }, antes = M.videoEl(L).src.split('/').pop();
    for (let i = 0; i < 60 && M.PROXIES.size < 2; i++) await new Promise(r => setTimeout(r, 50));
    await M.ensureMedia(doc); return { antes, despues: M.videoEl(L).src.split('/').pop(), copias: [...M.PROXIES.keys()] };
  });
  expect(r).toEqual({ antes: 'g1.mp4', despues: 'g1.proxy.mp4', copias: ['g1', 'g2'] }); expect(pedidos).toEqual(['medios/g1.mp4', 'medios/g2.mp4']); expect(tope).toBe(1);
  await expect(page.locator('#toast')).toContainText('Vista previa ligera lista');
});

test('N.4 app: «Espacio de medios…» enseña lo que pesa y lo que no usa ningún proyecto; borra solo con confirmación', async ({ page }) => {
  const ahora = new Date('2026-10-25T12:00:00').getTime(), viejo = ahora - 5 * 24 * 3600e3, borrados = []; // el reloj de la página está fijo (abrirApp)
  await page.route(/\/api\/estado$/, r => json(r, ESTADO));
  await page.route(/\/api\/medios\/uso$/, r => json(r, { carpeta: 'C:\\app\\medios', total: 1.5 * 1073741824, otros: 5e6, archivos: [
    { archivo: 'medios/usado.mp4', bytes: 800e6, mtime: viejo },
    { archivo: 'medios/usado.proxy.mp4', bytes: 90e6, mtime: viejo },
    { archivo: 'medios/picos/usado.mp4.json', bytes: 40e3, mtime: viejo },
    { archivo: 'medios/huerfano.mp4', bytes: 600e6, mtime: viejo },
    { archivo: 'medios/vieja-toma.m4a', bytes: 4e6, mtime: viejo },
    { archivo: 'medios/recien.mp4', bytes: 10e6, mtime: ahora - 3600e3 },
  ] }));
  await page.route(/\/api\/medios\/borrar$/, r => { borrados.push(r.request().postDataJSON().archivos); return json(r, { borrados: borrados.at(-1).length, bytes: 604e6, fallos: [] }); });
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
    await DB.put('projects', { id: 'otro-proyecto', kind: 'motion', name: 'Otro', updated: Date.now(), doc: { layers: [], media: [{ id: 'usado', kind: 'video', name: 'u.mp4', file: 'medios/usado.mp4' }] } });
    const { abrirEspacioMedios } = await import('/src/ui/editor/EspacioMedios.jsx');
    abrirEspacioMedios(ed);
  });
  const dlg = page.locator('dialog[open]');
  await expect(dlg.getByTestId('espacio-total')).toContainText('1,50 GB');
  const lista = dlg.locator('.espacio-lista li');
  await expect(lista).toHaveCount(2); // solo lo sobrante y no reciente: ni lo usado, ni su copia ligera ni su onda, ni lo de las últimas 24 h
  await expect(lista.nth(0)).toContainText('huerfano.mp4'); await expect(lista.nth(0)).toContainText('572,2 MB');
  await expect(lista.nth(1)).toContainText('vieja-toma.m4a');
  await expect(dlg).toContainText('1 archivo de las últimas 24 h no se ofrece');
  expect(borrados).toEqual([]); // nada se borra solo
  const boton = dlg.getByRole('button', { name: /Borrar 2 archivos/ });
  await boton.click(); // primera pulsación: pide confirmación
  expect(borrados).toEqual([]);
  await expect(dlg.getByRole('button', { name: /¿Borrar 2 de verdad\?/ })).toBeVisible();
  await lista.nth(1).locator('input').uncheck(); // se quita uno de la lista: el texto del botón sigue lo marcado
  await expect(dlg.getByRole('button', { name: /Borrar 1 archivo/ })).toBeVisible();
  await dlg.getByRole('button', { name: /Borrar 1 archivo/ }).click(); await dlg.getByRole('button', { name: /¿Borrar 1 de verdad\?/ }).click();
  await expect(dlg.getByTestId('espacio-resultado')).toContainText('Borrados 1 archivo');
  expect(borrados).toEqual([['medios/huerfano.mp4']]);
});
