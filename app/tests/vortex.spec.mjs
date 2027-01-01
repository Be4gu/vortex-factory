// Vortex Factory: la pizarra y Beagu Studio, con su código de verdad, en un solo servidor y una sola ventana (docs/adr/0004).
import { dondeBeagu } from '../servidor/beagu.mjs';
import { test, expect } from './base.mjs';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

const APP = path.resolve(import.meta.dirname, '..'), REAL = dondeBeagu();
test.skip(!fs.existsSync(path.join(REAL, 'dist', 'index.html')), 'Beagu Studio no está compilado en este ordenador'); test.setTimeout(60000);
const libre = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
/** pide algo con las cabeceras que se digan (fetch no deja poner «host» ni «sec-fetch-site») */
const pide = (puerto, ruta, { method = 'GET', headers = {} } = {}) => new Promise((si, no) => { const r = http.request({ host: '127.0.0.1', port: puerto, path: ruta, method, headers }, s => { let t = ''; s.on('data', d => { t += d; if (/text\/event-stream/.test(s.headers['content-type'])) { r.destroy(); si({ codigo: s.statusCode, cabeceras: s.headers, texto: t }); } }); s.on('end', () => si({ codigo: s.statusCode, cabeceras: s.headers, texto: t })); }); r.on('error', no); r.end(); });
const viejo = f => { for (const d of ['servidor', 'dist']) fs.cpSync(path.join(REAL, d), path.join(f, d), { recursive: true, filter: x => !/[\\/]bg([\\/]|$)/.test(x) }); fs.copyFileSync(path.join(REAL, 'servidor.mjs'), path.join(f, 'servidor.mjs')); };

const procesos = [];
async function arranca(mundo, env = {}, { archivo = 'vortex.mjs', dice = /Vortex Factory en (\S+)/ } = {}) {
  const p = spawn(process.execPath, [path.join(APP, archivo)], { env: { ...process.env, PIZARRA_DATOS: mundo.datos, PIZARRA_SIN_VENTANA: '1', BEAGU_SIN_NAVEGADOR: '1', PIZARRA_DIST: 'dist-pruebas', PIZARRA_CLAUDE: path.join(APP, 'tests', 'claude-falso.mjs'), PIZARRA_PRUEBA: mundo.raiz, PIZARRA_BEAGU: mundo.beagu, PIZARRA_RESOLVE: '', BEAGU_CARPETA: mundo.beagu, BEAGU_CANAL_DIR: mundo.disco, BEAGU_DAVINCI_SCRIPTS: path.join(mundo.raiz, 'scripts'), ...env } }); procesos.push(p); let s = '';
  p.fin = new Promise(r => p.on('exit', r)); await new Promise((si, no) => { const mira = d => { s += d; if (dice.test(s)) si(); }; p.stdout.on('data', mira); p.stderr.on('data', mira); p.on('exit', c => no(new Error(`salió con ${c}: ${s}`))); }); p.url = dice.exec(s)[1]; return p;
}
test.afterEach(async () => { await Promise.all(procesos.splice(0).map(p => { p.kill(); return p.fin; })); });

test('una ventana con las dos partes: se cambia de pestaña, la pizarra abre Brutos y todo sale del mismo servidor', async ({ mundo, page }) => {
  fs.mkdirSync(mundo.beagu, { recursive: true }); viejo(mundo.beagu); const puerto = await libre(), p = await arranca(mundo, { VORTEX_PUERTO: String(puerto) }), fallos = [], pedidos = new Set(); expect(p.url).toBe(`http://localhost:${puerto}/#pizarra`);
  page.on('pageerror', e => fallos.push(e.message)); page.on('request', r => pedidos.add(new URL(r.url()).host)); await page.goto(p.url);
  await expect(page).toHaveTitle('Vortex Factory'); const tab = n => page.getByRole('tab', { name: n, exact: true }), piz = page.frameLocator('#mod-pizarra iframe');
  await expect(tab('Pizarra')).toHaveAttribute('aria-selected', 'true'); await expect(piz.locator('.tarjeta')).toHaveCount(5); await expect(tab('Brutos')).toBeVisible({ timeout: 15000 }); expect(await page.locator('.modtabs button:visible').allTextContents()).toEqual(['Pizarra', 'Brutos', 'Miniaturas']);
  // lo que se hace en la pizarra se guarda, y sigue ahí al ir y volver
  await piz.getByRole('button', { name: '+ Encargo' }).click(); await page.keyboard.press('Escape'); await expect(piz.locator('.tarjeta')).toHaveCount(6); await expect(piz.locator('.guardado')).toHaveText('Guardado');
  await tab('Miniaturas').click(); await expect(page.locator('#mod-miniaturas')).toBeVisible(); await expect(page.locator('#mod-pizarra')).toBeHidden(); await tab('Pizarra').click(); await expect(piz.locator('.tarjeta')).toHaveCount(6); expect(mundo.guardada().tarjetas).toHaveLength(6);
  // desde la pizarra se pasa a Brutos y al editor sin abrir otra ventana
  const abre = donde => page.frames().find(f => /\/pizarra\/$/.test(f.url())).evaluate(d => fetch('api/beagu/prueba/abre', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ donde: d }) }).then(r => r.status), donde);
  expect(await abre('brutos')).toBe(200); await expect(tab('Brutos')).toHaveAttribute('aria-selected', 'true'); expect(await abre('motion')).toBe(200); await expect(page.locator('#mod-motion')).toBeVisible(); expect(page.context().pages()).toHaveLength(1);
  // los avisos de la pizarra, que no se cierran, van por el otro nombre: no quitan conexiones a los vídeos
  expect([...pedidos].sort()).toEqual([`127.0.0.1:${puerto}`, `localhost:${puerto}`]); expect(fallos).toEqual([]);
});

test('claro, oscuro o el de Windows: vale para las dos partes a la vez y se recuerda', async ({ mundo, page }) => {
  fs.mkdirSync(mundo.beagu, { recursive: true }); viejo(mundo.beagu); const p = await arranca(mundo, { VORTEX_PUERTO: String(await libre()) }); await page.emulateMedia({ colorScheme: 'light' }); await page.goto(p.url);
  const piz = page.frameLocator('#mod-pizarra iframe'), modo = page.getByLabel('Modo de color'); await expect(piz.locator('.tarjeta')).toHaveCount(5);
  const fondos = async () => [await page.evaluate(() => getComputedStyle(document.body).backgroundColor), await piz.locator('body').evaluate(b => getComputedStyle(b).backgroundColor)], CLARO = 'rgb(233, 244, 246)', OSCURO = 'rgb(10, 26, 31)';
  const logo = () => page.locator('.brand img').evaluateAll(l => l.filter(i => i.offsetWidth && i.naturalWidth).map(i => i.getAttribute('src'))); // el que se ve
  await expect(modo).toHaveValue('auto'); expect(await fondos()).toEqual([CLARO, CLARO]); await page.emulateMedia({ colorScheme: 'dark' }); await expect.poll(fondos).toEqual([OSCURO, OSCURO]);
  await modo.selectOption('claro'); await expect.poll(fondos).toEqual([CLARO, CLARO]); await page.reload(); await expect(piz.locator('.tarjeta')).toHaveCount(5); await expect(modo).toHaveValue('claro'); expect(await fondos()).toEqual([CLARO, CLARO]);
  await page.emulateMedia({ colorScheme: 'light' }); await modo.selectOption('oscuro'); await expect.poll(fondos).toEqual([OSCURO, OSCURO]); await expect.poll(logo).toEqual(['remolino-oscuro-pequeno.svg']); // elegido a mano, aunque Windows esté en claro
  await modo.selectOption('auto'); await expect.poll(fondos).toEqual([CLARO, CLARO]); await expect.poll(logo).toEqual(['remolino-claro-pequeno.svg']);
  // los colores con el mismo papel son los mismos en las dos partes, en los dos modos
  const lee = (l, d) => l.map(k => getComputedStyle(d.documentElement).getPropertyValue(k).trim().toLowerCase().replace(/^#fff$/, '#ffffff')), SUYOS = ['--bg', '--panel', '--fg', '--muted', '--line2', '--accent', '--accent-ink', '--focus'], MIOS = ['--papel', '--hoja', '--tinta', '--suave', '--linea', '--cian', '--sobre', '--foco'];
  for (const m of ['claro', 'oscuro']) { await modo.selectOption(m); await expect.poll(fondos).toEqual(m === 'claro' ? [CLARO, CLARO] : [OSCURO, OSCURO]); const f = page.frames().find(x => /\/pizarra\/$/.test(x.url())); expect(await f.evaluate(`(${lee})(${JSON.stringify(MIOS)}, document)`)).toEqual(await page.evaluate(`(${lee})(${JSON.stringify(SUYOS)}, document)`)); }
});

test('solo se atiende a su propia ventana', async ({ mundo }) => {
  fs.mkdirSync(mundo.beagu, { recursive: true }); viejo(mundo.beagu); const puerto = await libre(); await arranca(mundo, { VORTEX_PUERTO: String(puerto) }); const host = `localhost:${puerto}`;
  for (const r of ['/pizarra/api/canales', '/api/vortex', '/pizarra/']) { expect((await pide(puerto, r, { headers: { host } })).codigo, r).toBe(200); expect((await pide(puerto, r, { headers: { host: 'otra.web' } })).codigo, r).toBe(403); expect((await pide(puerto, r, { headers: { host, origin: 'http://otra.web', 'sec-fetch-site': 'cross-site' } })).codigo, r).toBe(403); expect((await pide(puerto, r, { headers: { host, 'sec-fetch-site': 'cross-site' } })).codigo, r).toBe(403); }
  const av = await pide(puerto, '/pizarra/api/avisos', { headers: { host: `127.0.0.1:${puerto}`, origin: `http://${host}`, 'sec-fetch-site': 'cross-site' } }); expect(av.codigo).toBe(200); expect(av.cabeceras['access-control-allow-origin']).toBe(`http://${host}`);
  expect((await pide(puerto, '/pizarra/', { headers: { host } })).cabeceras['content-security-policy']).toContain("frame-ancestors 'self'"); expect((await pide(puerto, '/pizarra', { headers: { host } })).cabeceras.location).toBe('/pizarra/');
  expect((await pide(puerto, '/api/vortex/relevo', { method: 'POST', headers: { host, origin: 'http://otra.web' } })).codigo).toBe(403); expect((await pide(puerto, '/pizarra/../../servidor.mjs', { headers: { host } })).codigo).toBe(404);
});

test('abrirla dos veces no arranca dos; una versión nueva releva a la vieja, y se apaga sola sin ventanas', async ({ mundo }) => {
  fs.mkdirSync(mundo.beagu, { recursive: true }); viejo(mundo.beagu); const VORTEX_PUERTO = String(await libre()), una = await arranca(mundo, { VORTEX_PUERTO, PIZARRA_VERSION: '1' });
  const otra = arranca(mundo, { VORTEX_PUERTO, PIZARRA_VERSION: '1' }); await expect(otra).rejects.toThrow('salió con 0'); expect(una.exitCode).toBeNull();
  const nueva = await arranca(mundo, { VORTEX_PUERTO, PIZARRA_VERSION: '2', PIZARRA_ESPERA: '1500' }); expect(await una.fin).toBe(0); expect(JSON.parse((await pide(+VORTEX_PUERTO, '/api/vortex')).texto).version).toBe('2'); expect(await nueva.fin).toBe(0);
});

test('si Beagu Studio ya estaba abierto solo, lo explica y sigue al cerrarlo; y sin Beagu Studio abre la pizarra', async ({ mundo, page }) => {
  fs.mkdirSync(mundo.beagu, { recursive: true }); viejo(mundo.beagu); const VORTEX_PUERTO = String(await libre()), solo = spawn(process.execPath, [path.join(mundo.beagu, 'servidor.mjs')], { env: { ...process.env, BEAGU_PUERTO: VORTEX_PUERTO, BEAGU_SIN_NAVEGADOR: '1', BEAGU_CARPETA: mundo.beagu, VORTEX: '', BEAGU_VORTEX: '' } }); solo.fin = new Promise(r => solo.on('exit', r)); procesos.push(solo);
  await expect.poll(() => pide(+VORTEX_PUERTO, '/api/estado').then(r => r.codigo, () => 0), { timeout: 15000 }).toBe(200); expect(JSON.parse((await pide(+VORTEX_PUERTO, '/api/estado')).texto).vortex).toBeUndefined();
  const p = await arranca(mundo, { VORTEX_PUERTO, PIZARRA_SIN_VENTANA: '1' }, { dice: /espero en (\S+)/ }); await page.goto(p.url); await expect(page.getByRole('heading')).toHaveText('Beagu Studio ya estaba abierto'); solo.kill();
  await expect(page.frameLocator('#mod-pizarra iframe').locator('.tarjeta')).toHaveCount(5, { timeout: 20000 });
  fs.rmSync(path.join(mundo.beagu, 'servidor.mjs')); const sin = await arranca(mundo, { VORTEX_PUERTO: String(await libre()), PIZARRA_PUERTO: '0' }, { dice: /Pizarra en (\S+)/ }); expect((await fetch(sin.url)).status).toBe(200);
});
