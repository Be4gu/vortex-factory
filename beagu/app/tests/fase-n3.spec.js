// Fase N.3 (04/11/2026): estado de carga al abrir un proyecto, importaciones con barra de progreso y Cancelar que mata ffmpeg y limpia lo
// que dejó a medias, y «Quitar fondo» con tiempo máximo y un mensaje claro.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, json, nuevaAnimacion } = require('./servidor-simulado');

const APP = path.join(__dirname, '..');

test.describe('N.3 servidor: cancelar una conversión', () => {
  test.describe.configure({ mode: 'serial' });
  let S;
  test.beforeAll(async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fn3-')), app = path.join(d, 'app');
    fs.mkdirSync(path.join(app, 'dist'), { recursive: true }); fs.writeFileSync(path.join(app, 'dist', 'index.html'), '<!doctype html>HOLA');
    const proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: app, BEAGU_PUERTO: '47662', BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') }, windowsHide: true });
    S = { d, medios: path.join(app, 'medios'), proc };
    for (let i = 0; i < 100; i++) { try { if ((await fetch('http://127.0.0.1:47662/api/estado')).ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error('El servidor no arranca');
  });
  test.afterAll(() => { try { S.proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(S.d, { recursive: true, force: true }); });
  const url = p => 'http://127.0.0.1:47662' + p, cab = { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:47662' };

  test('cancelar a mitad: el trabajo queda cancelado y no sobra ningún archivo a medias en medios/', async () => {
    const r = await fetch(url('/api/medios?id=lento1abcd&nombre=lento.mov&convertir=video'), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Origin: 'http://127.0.0.1:47662' }, body: 'ORIGEN' });
    expect(r.status).toBe(202);
    const { trabajo } = await r.json();
    await new Promise(r2 => setTimeout(r2, 300));
    expect((await (await fetch(url('/api/trabajos/' + trabajo))).json()).progreso).toBeGreaterThan(0); // va avanzando
    expect((await fetch(url(`/api/trabajos/${trabajo}/cancelar`), { method: 'POST', headers: cab })).status).toBe(200);
    let t; for (let i = 0; i < 50; i++) { t = await (await fetch(url('/api/trabajos/' + trabajo))).json(); if (t.estado !== 'en curso') break; await new Promise(r2 => setTimeout(r2, 100)); }
    expect(t.estado).toBe('cancelado');
    await new Promise(r2 => setTimeout(r2, 200));
    expect(fs.existsSync(S.medios) ? fs.readdirSync(S.medios) : []).toEqual([]);
  });
});

/* ffmpeg de verdad (si está): cancelar mata el proceso y no deja el archivo de salida */
test('N.3 ffmpeg real: cancelar la conversión mata el proceso y borra la salida', async () => {
  const FF = require('../servidor/ffmpeg.cjs');
  let ff; try { ff = FF.findFfmpeg(); } catch (e) { test.skip(true, 'sin ffmpeg'); }
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fn3r-')), ent = path.join(d, 'ent.mp4'), sal = path.join(d, 'sal.mp4');
  try {
    expect(spawnSync(ff.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=40', '-f', 'lavfi', '-i', 'sine=d=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-shortest', '-y', ent]).status).toBe(0);
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 700);
    const t0 = Date.now();
    await expect(FF.convertirAMp4(ent, sal, { dur: 40, signal: ctl.signal })).rejects.toMatchObject({ cancelado: true });
    expect(Date.now() - t0, 'ha parado enseguida').toBeLessThan(6000);
    expect(fs.existsSync(sal)).toBe(false);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

/* ---------- la app ---------- */
test('N.3 app: importar con ffmpeg enseña barra de progreso y Cancelar de verdad cancela el trabajo', async ({ page }) => {
  const cancelados = [];
  await page.route(/\/api\/estado$/, r => json(r, ESTADO));
  await page.route(/\/api\/medios\?/, r => json(r, { trabajo: 'dddddddddddd' }, 202));
  await page.route(/\/api\/trabajos\/dddddddddddd\/cancelar$/, r => { cancelados.push(1); return json(r, { ok: true }); });
  await page.route(/\/api\/trabajos\/dddddddddddd$/, r => json(r, cancelados.length ? { id: 'd', estado: 'cancelado', progreso: .4 } : { id: 'd', estado: 'en curso', progreso: .4, mensaje: 'Convirtiendo' }));
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  await page.evaluate(async () => { const S = await import('/src/services/servidor.js'); await S.servidorNode(true); const ed = window.__CS.MODS.motion; window.__imp = ed.importFile(new File(['no es un vídeo'], 'grande.mov', { type: 'video/quicktime' })); });
  const barra = page.locator('.impstatus');
  await expect(barra).toBeVisible();
  await expect(barra.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
  await barra.getByRole('button', { name: 'Cancelar' }).click();
  expect(await page.evaluate(() => window.__imp)).toBeNull();
  expect(cancelados.length).toBe(1);
  await expect(page.getByText('cancelada: no se ha guardado nada')).toBeVisible();
  await expect(barra).toHaveCount(0);
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.media || [])).toEqual([]);
});

test('N.3 app: al abrir un proyecto lento sale «Abriendo…» y desaparece al terminar', async ({ page }) => {
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  await page.evaluate(() => {
    const ed = window.__CS.MODS.motion, orig = ed.loadBgImage.bind(ed);
    ed.loadBgImage = async () => { await new Promise(r => setTimeout(r, 1200)); return orig(); };
    window.__abre = ed.loadRecord({ id: 'pp1', name: 'Mi short', doc: { ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, updated: 1 });
  });
  const cargando = page.locator('.cargando');
  await expect(cargando).toBeVisible();
  await expect(cargando).toContainText('Abriendo «Mi short»');
  await page.evaluate(() => window.__abre);
  await expect(cargando).toHaveCount(0);
});

test('N.3 app: Quitar fondo se para con un mensaje claro si el motor no da señales', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { BGR } = await import('/src/services/bgremoval.js');
    BGR.timeout = 0.4; BGR.worker = { postMessage() {}, terminate() { BGR.terminado = true; } }; // un motor que no contesta
    const cv = document.createElement('canvas'); cv.width = cv.height = 8;
    const t0 = performance.now();
    try { await BGR.mask(cv); return { ok: true }; } catch (e) { return { msg: e.message, ms: performance.now() - t0, terminado: !!BGR.terminado, worker: BGR.worker, busy: BGR.busy }; }
  });
  expect(r.ok).toBeUndefined();
  expect(r.msg).toContain('sin avanzar y se ha parado');
  expect(r.msg).toContain('foto más pequeña');
  expect(r.ms).toBeGreaterThan(300); expect(r.ms).toBeLessThan(3000);
  expect(r.terminado).toBe(true); expect(r.worker).toBeNull();
});
