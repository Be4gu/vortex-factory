// Fase K.6 (copia de seguridad automática en disco) y K.8 (errores de exportación que no se pierden).
// K.6: el servidor de Node se arranca de verdad, en una carpeta temporal (como servidor-node.spec.js); la app se prueba con el servidor de
// desarrollo de Vite y un puente que manda sus peticiones a «copias/» a ese servidor de verdad. K.8: sin vídeos reales, todo se hace por código.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const APP = path.join(__dirname, '..');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (n = 40, relleno = 1) => Buffer.concat([PNG, Buffer.alloc(n, relleno)]);
const dos = n => String(n).padStart(2, '0');
const nombreDe = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}_${dos(d.getHours())}${dos(d.getMinutes())}`;
const hace = (dias, h = 12, m = 0) => { const d = new Date(); d.setDate(d.getDate() - dias); d.setHours(h, m, 0, 0); return d; };
const foto = ({ proyectos = 1, imagenes = [], fecha = new Date() } = {}) => ({
  app: 'beagu-studio', tipo: 'copia', version: 1, fecha: fecha.toISOString(),
  proyectos: Array.from({ length: proyectos }, (_, i) => ({ id: 'p' + i, kind: 'motion', name: 'Proyecto ' + i, updated: 1, doc: { layers: [] } })),
  imagenes: imagenes.map(id => ({ id, tipo: 'imagen', archivo: `imagenes/${id}.png` })),
});

/* un servidor de Node de verdad en una carpeta temporal */
function arrancar(puerto, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-copias-')), app = path.join(dir, 'app');
  fs.mkdirSync(path.join(app, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(app, 'dist', 'index.html'), '<!doctype html>HOLA');
  fs.writeFileSync(path.join(app, 'servidor.mjs'), 'SECRETO DE LA APP'); // fuera de las carpetas que se sirven
  fs.writeFileSync(path.join(dir, 'secreto.txt'), 'FUERA DE LA APP');
  let salida = '';
  const proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: app, BEAGU_PUERTO: String(puerto), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs'), ...env }, windowsHide: true });
  proc.stdout.on('data', d => { salida += d; }); proc.stderr.on('data', d => { salida += d; });
  return { dir, app, copias: path.join(app, 'copias'), imagenes: path.join(app, 'copias', 'imagenes'), proc, puerto, salida: () => salida };
}
async function listo(S) {
  for (let i = 0; i < 100; i++) { try { const r = await fetch(`http://127.0.0.1:${S.puerto}/api/estado`); if (r.ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
  throw new Error('El servidor no arranca:\n' + S.salida());
}
function parar(S) { try { S.proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(S.dir, { recursive: true, force: true }); }
/* petición con la ruta tal cual (fetch la normalizaría) */
function pedir(S, ruta, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const rq = http.request({ host: '127.0.0.1', port: S.puerto, path: ruta, method, headers: { Host: `localhost:${S.puerto}`, ...headers } }, res => {
      const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    rq.on('error', reject); if (body) rq.write(body); rq.end();
  });
}
const json = r => JSON.parse(r.body.toString('utf8'));
const lsJson = S => { try { return fs.readdirSync(S.copias).filter(f => f.endsWith('.json')).sort(); } catch (e) { return []; } };
const lsImg = S => { try { return fs.readdirSync(S.imagenes).sort(); } catch (e) { return []; } };
const limpiar = S => fs.rmSync(S.copias, { recursive: true, force: true });
const origen = S => ({ Origin: `http://localhost:${S.puerto}` });
const put = (S, ruta, body, headers = {}) => pedir(S, ruta, { method: 'PUT', headers: { ...origen(S), 'Content-Length': String(Buffer.byteLength(body)), ...headers }, body });

/* ================= K.6: el servidor ================= */
test.describe('K.6 servidor: copias/', () => {
  test.describe.configure({ mode: 'serial' });
  /** @type {ReturnType<typeof arrancar>} */ let S;
  test.beforeAll(async () => { S = arrancar(47641, { BEAGU_COPIAS_MAX: '3000' }); await listo(S); });
  test.afterAll(() => parar(S));
  test.beforeEach(() => limpiar(S));

  test('guarda una instantánea y una imagen (una sola vez), las lista y las devuelve', async () => {
    const im = png(100, 7);
    expect((await put(S, '/copias/imagenes/abcd1234.png', im)).status).toBe(204);
    expect(fs.readFileSync(path.join(S.imagenes, 'abcd1234.png')).equals(im)).toBe(true);
    // las imágenes no cambian: la segunda vez no se vuelve a escribir (ni se pisa)
    expect((await put(S, '/copias/imagenes/abcd1234.png', png(100, 9))).status).toBe(204);
    expect(fs.readFileSync(path.join(S.imagenes, 'abcd1234.png')).equals(im)).toBe(true);
    const snap = foto({ proyectos: 2, imagenes: ['abcd1234'] });
    expect((await put(S, '/copias/2026-10-31_1530.json', JSON.stringify(snap))).status).toBe(204);
    expect(lsJson(S)).toEqual(['2026-10-31_1530.json']);
    const idx = json(await pedir(S, '/copias/indice.json'));
    expect(idx).toMatchObject({ app: 'beagu-studio', tipo: 'indice-copias', imagenes: ['abcd1234.png'] });
    expect(idx.copias).toHaveLength(1);
    expect(idx.copias[0]).toMatchObject({ nombre: '2026-10-31_1530', proyectos: 2 });
    expect(idx.copias[0].bytes).toBe(fs.statSync(path.join(S.copias, '2026-10-31_1530.json')).size + im.length); // la copia y las imágenes que cita
    expect(json(await pedir(S, '/copias/2026-10-31_1530.json'))).toEqual(snap);
    expect((await pedir(S, '/copias/imagenes/abcd1234.png')).body.equals(im)).toBe(true);
    expect(fs.readdirSync(S.copias).filter(f => f.endsWith('.tmp'))).toEqual([]);
  });

  test('no se puede escribir fuera de copias/ ni con nombres que no sean los de una copia o una imagen', async () => {
    const malas = ['/copias/../servidor.mjs', '/copias/..%2fservidor.mjs', '/copias/%2e%2e/servidor.mjs', '/copias/imagenes/..%2f..%2fservidor.mjs', '/copias/imagenes/../../servidor.mjs',
      '/copias/imagenes/..%5c..%5cservidor.mjs', '/copias/imagenes/a.png/../../../servidor.mjs', '/copias/servidor.mjs', '/copias/x.json', '/copias/2026-13-45_2599.json',
      '/copias/2026-10-31_1530.exe', '/copias/2026-10-31_1530.json/extra', '/copias/indice.json', '/copias/imagenes/a.exe', '/copias/imagenes/' + 'a'.repeat(65) + '.png',
      '/copias/imagenes/a%20b.png', '/copias/imagenes/a:b.png', '/copias/imagenes/.png', '/copias/imagenes/%00.png', '/copias/imagenes/a.png::$DATA', '/Copias/2026-10-31_1530.json',
      '/copias//2026-10-31_1530.json', '/inbox/2026-10-31_1530.json', '/copias', '/copias/imagenes', '/servidor.mjs', '/../secreto.txt'];
    const cuerpo = JSON.stringify(foto());
    for (const m of malas) {
      const r = await put(S, m, m.includes('imagenes') ? png() : cuerpo);
      expect(r.status, m).not.toBe(204); expect(r.status, m).toBeLessThan(500);
    }
    expect(fs.readFileSync(path.join(S.app, 'servidor.mjs'), 'utf8')).toBe('SECRETO DE LA APP');
    expect(fs.readFileSync(path.join(S.dir, 'secreto.txt'), 'utf8')).toBe('FUERA DE LA APP');
    // no ha quedado nada escrito: ni dentro de copias/ ni suelto por la carpeta de la app
    expect(lsJson(S)).toEqual([]); expect(lsImg(S)).toEqual([]);
    expect(fs.readdirSync(S.app).sort()).toEqual(['dist', 'servidor.mjs']); expect(fs.readdirSync(S.dir).sort()).toEqual(['app', 'secreto.txt']);
  });

  test('comprueba lo que llega: un PNG de verdad, un JSON de copia, un tamaño razonable y que la petición sea de la propia app', async () => {
    const nombre = '/copias/2026-10-31_1530.json';
    expect((await put(S, '/copias/imagenes/falso0001.png', Buffer.from('esto no es un png'))).status).toBe(400);
    expect((await put(S, nombre, '{ esto no es json')).status).toBe(400);
    expect((await put(S, nombre, JSON.stringify({ app: 'otra-cosa', tipo: 'copia', proyectos: [], imagenes: [] }))).status).toBe(400);
    expect((await put(S, nombre, JSON.stringify({ app: 'beagu-studio', tipo: 'copia', proyectos: 'no' }))).status).toBe(400);
    expect((await put(S, '/copias/imagenes/grande001.png', png(3000))).status).toBe(403); // el límite de esta prueba son 3000 bytes: 3008 ya no
    expect((await put(S, '/copias/imagenes/justo0001.png', png(2992))).status).toBe(204); // 3000 justos, sí
    expect((await pedir(S, '/copias/imagenes/vacio0001.png', { method: 'PUT', headers: origen(S) })).status).toBe(403);
    expect((await put(S, nombre, JSON.stringify(foto()), { Origin: 'http://evil.example' })).status).toBe(403);
    expect((await put(S, nombre, JSON.stringify(foto()), { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await put(S, nombre, JSON.stringify(foto()), { Host: 'evil.example:47641' })).status).toBe(403);
    expect(lsJson(S)).toEqual([]); expect(lsImg(S)).toEqual(['justo0001.png']);
    expect(fs.readdirSync(S.copias).filter(f => f.endsWith('.tmp'))).toEqual([]); expect(fs.readdirSync(S.imagenes).filter(f => f.endsWith('.tmp'))).toEqual([]);
  });

  test('retención: las 10 últimas más una por día durante 30 días; las imágenes que ninguna copia usa se borran', async () => {
    fs.mkdirSync(S.imagenes, { recursive: true });
    const escribe = (d, imagenes = []) => fs.writeFileSync(path.join(S.copias, nombreDe(d) + '.json'), JSON.stringify(foto({ imagenes, fecha: d })));
    for (let m = 0; m < 14; m++) escribe(hace(0, 12, m), m === 0 ? ['viejaB1'] : []); // hoy: 14 (12:00 a 12:13); la primera cita una imagen
    for (const h of [9, 10, 11]) escribe(hace(2, h)); // hace 2 días: 3 (se queda la de las 11)
    escribe(hace(5), ['quedaA1']); // hace 5 días: 1
    escribe(hace(29)); // hace 29 días: 1 (aún dentro de los 30)
    escribe(hace(31, 9), ['viejaB1']); escribe(hace(31, 10)); escribe(hace(60)); // más viejas: fuera
    const hora = Date.now() / 1000;
    for (const [id, edad] of [['quedaA1', 7200], ['viejaB1', 7200], ['huerfana1', 7200], ['reciente1', 0]]) {
      const f = path.join(S.imagenes, id + '.png'); fs.writeFileSync(f, png()); fs.utimesSync(f, hora - edad, hora - edad);
    }
    const resto = path.join(S.copias, 'subida.json.abc123.tmp'); fs.writeFileSync(resto, 'a medias'); fs.utimesSync(resto, hora - 7200, hora - 7200); // una subida que se quedó a medias hace 2 horas
    // llega una nueva (la 15 de hoy): se aplica la retención
    expect((await put(S, `/copias/${nombreDe(hace(0, 12, 14))}.json`, JSON.stringify(foto()))).status).toBe(204);
    const quedan = lsJson(S).map(f => f.slice(0, -5));
    const esperadas = [...Array.from({ length: 10 }, (_, i) => nombreDe(hace(0, 12, 5 + i))), nombreDe(hace(2, 11)), nombreDe(hace(5)), nombreDe(hace(29))].sort();
    expect(quedan).toEqual(esperadas);
    // las imágenes: la que cita una copia que se queda, y la recién subida (10 minutos de gracia), se quedan; el resto se va
    expect(lsImg(S)).toEqual(['quedaA1.png', 'reciente1.png']);
    expect(fs.existsSync(resto)).toBe(false);
    // la lista viene de la más reciente a la más antigua
    const idx = json(await pedir(S, '/copias/indice.json'));
    expect(idx.copias.map(c => c.nombre)).toEqual([...esperadas].reverse());
  });

  test('una copia dañada no impide listar ni borra imágenes que no se sabe si necesita', async () => {
    fs.mkdirSync(S.imagenes, { recursive: true });
    fs.writeFileSync(path.join(S.copias, nombreDe(hace(1)) + '.json'), '{ dañada');
    const f = path.join(S.imagenes, 'suelta001.png'); fs.writeFileSync(f, png()); fs.utimesSync(f, Date.now() / 1000 - 7200, Date.now() / 1000 - 7200);
    expect((await put(S, `/copias/${nombreDe(hace(0))}.json`, JSON.stringify(foto()))).status).toBe(204);
    const idx = json(await pedir(S, '/copias/indice.json'));
    expect(idx.copias.find(c => c.nombre === nombreDe(hace(1)))).toMatchObject({ proyectos: 0, dañada: true });
    expect(lsImg(S)).toEqual(['suelta001.png']);
  });
});

/* ================= K.6: la app con el servidor ================= */
/* manda las peticiones a copias/ de la página (Vite) al servidor de Node de verdad */
async function puente(page, S) {
  await page.route(/\/copias\//, async route => {
    const rq = route.request(), u = new URL(rq.url()), headers = { ...rq.headers() };
    delete headers.host; delete headers['content-length']; headers.origin = `http://127.0.0.1:${S.puerto}`;
    const resp = await route.fetch({ url: `http://127.0.0.1:${S.puerto}${u.pathname}${u.search}`, headers });
    await route.fulfill({ response: resp });
  });
}
/* un proyecto de Lienzo libre con nombre y, opcionalmente, una imagen registrada (devuelve su id) */
const nuevo = (page, nombre, conImagen = false) => page.evaluate(async ([nombre, conImagen]) => {
  const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
  await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, nombre); ed.T.setPlaying(false);
  let img = null;
  if (conImagen) {
    const { registerCanvas } = await import('/src/services/images.js'), { newCanvas } = await import('/src/core/base.js');
    const cv = newCanvas(8, 8), c = cv.getContext('2d'); c.fillStyle = '#e33'; c.fillRect(0, 0, 8, 8);
    img = registerCanvas(cv);
    for (let i = 0; i < 50 && !(await DB.get('images', img).catch(() => null)); i++) await new Promise(r => setTimeout(r, 40)); // se guarda sin esperar
  }
  return { pid: ed.pid, img };
}, [nombre, conImagen]);
const proyectosDb = page => page.evaluate(async () => { const { DB } = await import('/src/services/db.js'); return (await DB.all('projects')).map(p => ({ id: p.id, name: p.name, kind: p.kind, claude: !!p.claude })); });

test.describe('K.6 app: copias automáticas y «Restaurar copia…»', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ viewport: { width: 1440, height: 900 } });
  /** @type {ReturnType<typeof arrancar>} */ let S;
  test.beforeAll(async () => { S = arrancar(47643); await listo(S); });
  test.afterAll(() => parar(S));
  test.beforeEach(() => limpiar(S));

  test('hace una copia en disco con los proyectos y las imágenes, y no vuelve a subir lo que no ha cambiado', async ({ page }) => {
    await puente(page, S); await abrirApp(page, 'motion');
    const { img } = await nuevo(page, 'Uno', true);
    const r1 = await page.evaluate(async () => (await import('/src/services/copias.js')).hacerCopia({ ahora: new Date(2026, 9, 20, 10, 0) }));
    expect(r1).toMatchObject({ ok: true, nombre: '2026-10-20_1000' }); expect(r1.imagenes).toBeGreaterThanOrEqual(1);
    expect(lsJson(S)).toEqual(['2026-10-20_1000.json']);
    const c = JSON.parse(fs.readFileSync(path.join(S.copias, '2026-10-20_1000.json'), 'utf8'));
    expect(c).toMatchObject({ app: 'beagu-studio', tipo: 'copia' });
    expect(c.proyectos.map(p => p.name)).toContain('Uno'); expect(c.proyectos.every(p => p.doc && p.id && p.kind)).toBe(true);
    expect(c.imagenes.find(i => i.id === img)).toMatchObject({ tipo: 'imagen', archivo: `imagenes/${img}.png` });
    const disco = fs.readFileSync(path.join(S.imagenes, img + '.png')); expect(disco.subarray(0, 8).equals(PNG)).toBe(true);
    const mt = fs.statSync(path.join(S.imagenes, img + '.png')).mtimeMs;
    // sin cambios: no hace otra
    const r2 = await page.evaluate(async () => (await import('/src/services/copias.js')).hacerCopia({ ahora: new Date(2026, 9, 20, 10, 5) }));
    expect(r2).toMatchObject({ ok: true, omitida: 'igual' }); expect(lsJson(S)).toEqual(['2026-10-20_1000.json']);
    // con un cambio: otra, y la imagen no se vuelve a subir
    await page.evaluate(async () => { const ed = window.__CS.MODS.motion; ed.rename('Uno cambiado'); await ed.saveNow(); });
    const r3 = await page.evaluate(async () => (await import('/src/services/copias.js')).hacerCopia({ ahora: new Date(2026, 9, 20, 10, 10) }));
    expect(r3).toMatchObject({ ok: true, nombre: '2026-10-20_1010', imagenes: 0 });
    expect(lsJson(S)).toEqual(['2026-10-20_1000.json', '2026-10-20_1010.json']);
    expect(fs.statSync(path.join(S.imagenes, img + '.png')).mtimeMs).toBe(mt);
    expect(JSON.parse(fs.readFileSync(path.join(S.copias, '2026-10-20_1010.json'), 'utf8')).proyectos.map(p => p.name)).toContain('Uno cambiado');
  });

  test('sola: unos minutos después de un cambio, y al ocultar la pestaña', async ({ page }) => {
    await puente(page, S); await abrirApp(page, 'motion', { query: '?copias=800' }); // ?copias=ms acorta los 5 minutos solo para las pruebas
    await page.evaluate(async () => { const ed = window.__CS.MODS.motion; ed.rename('Cambio uno'); await ed.saveNow(); });
    const nombres = () => lsJson(S).map(f => JSON.parse(fs.readFileSync(path.join(S.copias, f), 'utf8')).proyectos.map(p => p.name)).flat();
    await expect.poll(nombres, { timeout: 15000 }).toContain('Cambio uno');
    // ocultar la pestaña con cambios sin guardar en copia: sale al momento (no espera a los minutos)
    await page.waitForTimeout(1500);
    await page.evaluate(async () => {
      const ed = window.__CS.MODS.motion; ed.rename('Cambio dos'); await ed.saveNow();
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(nombres, { timeout: 15000 }).toContain('Cambio dos');
  });

  test('«Restaurar copia…» como copias: vuelve lo que faltaba y lo distinto entra aparte, sin pisar nada', async ({ page }) => {
    await puente(page, S); await abrirApp(page, 'motion');
    const uno = await nuevo(page, 'Uno'), dos = await nuevo(page, 'Dos');
    await page.evaluate(async () => (await import('/src/services/copias.js')).hacerCopia({ ahora: new Date(2026, 9, 20, 10, 0) }));
    // después: Uno se borra y Dos cambia (y se le anota algo en el documento)
    await page.evaluate(async ([uno, dos]) => {
      const { DB } = await import('/src/services/db.js'), ed = window.__CS.MODS.motion;
      await DB.del('projects', uno); ed.rename('Dos cambiado'); ed.doc.dur = 7; await ed.saveNow();
    }, [uno.pid, dos.pid]);
    await page.locator('#mod-motion').getByRole('button', { name: 'Archivo' }).click();
    await page.getByRole('menuitem', { name: 'Restaurar copia…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Restaurar copia' });
    const fila = dlg.locator('li[data-nombre="2026-10-20_1000"]');
    await expect(fila).toContainText(/proyectos? ·/); await expect(fila).toContainText(/KB|MB/);
    await fila.getByRole('button', { name: 'Elegir' }).click();
    await expect(dlg.getByTestId('copia-proyectos')).toContainText('Uno');
    await dlg.getByRole('button', { name: 'Restaurar como copias' }).click();
    await expect(dlg.getByTestId('copia-resultado')).toContainText('Listo');
    const ahora = await proyectosDb(page);
    const nombres = ahora.map(p => p.name);
    expect(nombres).toContain('Uno'); // el que faltaba, tal cual
    expect(ahora.find(p => p.name === 'Uno').id).toBe(uno.pid);
    expect(nombres).toContain('Dos cambiado'); // lo que había, intacto
    expect(nombres).toContain('Dos (restaurado)'); // la versión de la copia, aparte
    expect(ahora.find(p => p.name === 'Dos (restaurado)').id).not.toBe(dos.pid);
    const docs = await page.evaluate(async ([dos]) => { const { DB } = await import('/src/services/db.js'); const a = await DB.get('projects', dos), b = (await DB.all('projects')).find(p => p.name === 'Dos (restaurado)'); return { actual: a.name + ':' + a.doc.dur, restaurado: b.doc.dur }; }, [dos.pid]);
    expect(docs.actual).toBe('Dos cambiado:7'); expect(docs.restaurado).not.toBe(7);
    // la segunda vez no duplica lo que ya está igual
    await dlg.getByRole('button', { name: 'Restaurar como copias' }).click();
    await expect(dlg.getByTestId('copia-resultado')).toContainText('ya estaban igual');
    expect((await proyectosDb(page)).filter(p => p.name === 'Uno')).toHaveLength(1);
  });

  test('«Restaurar copia…» Reemplazar todo: pide confirmación, guarda antes lo de ahora y deja los editores con la copia', async ({ page }) => {
    await puente(page, S); await abrirApp(page, 'motion');
    const uno = await nuevo(page, 'Uno'), dos = await nuevo(page, 'Dos');
    await page.evaluate(async () => (await import('/src/services/copias.js')).hacerCopia({ ahora: new Date(2026, 9, 20, 10, 0) }));
    await page.evaluate(async ([uno]) => { const { DB } = await import('/src/services/db.js'), ed = window.__CS.MODS.motion; await DB.del('projects', uno); ed.rename('Dos cambiado'); await ed.saveNow(); }, [uno.pid]);
    await page.locator('#mod-motion').getByRole('button', { name: 'Archivo' }).click();
    await page.getByRole('menuitem', { name: 'Restaurar copia…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Restaurar copia' });
    await dlg.locator('li[data-nombre="2026-10-20_1000"]').getByRole('button', { name: 'Elegir' }).click();
    await dlg.getByRole('button', { name: 'Reemplazar todo' }).click(); // la primera pulsación solo pregunta
    await expect(dlg.getByRole('button', { name: '¿Reemplazar todo?' })).toBeVisible();
    expect((await proyectosDb(page)).map(p => p.name)).toContain('Dos cambiado'); // todavía no ha tocado nada
    await dlg.getByRole('button', { name: '¿Reemplazar todo?' }).click();
    await expect(dlg.getByTestId('copia-resultado')).toContainText('los de la copia');
    const ahora = await proyectosDb(page), nombres = ahora.map(p => p.name);
    expect(nombres).toContain('Uno'); expect(nombres).toContain('Dos'); expect(nombres).not.toContain('Dos cambiado');
    // el editor abierto muestra el proyecto de la copia
    const ed = await page.evaluate(() => { const e = window.__CS.MODS.motion; return { pid: e.pid, name: e.pname }; });
    expect(ed).toEqual({ pid: dos.pid, name: 'Dos' });
    // antes de pisar, lo de ese momento quedó en una copia (con la hora de la página, fija en las pruebas)
    const previa = lsJson(S).filter(f => f !== '2026-10-20_1000.json');
    expect(previa).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(path.join(S.copias, previa[0]), 'utf8')).proyectos.map(p => p.name)).toContain('Dos cambiado');
  });

  test('sin servidor (Vite, claude.ai, servidor de respaldo): no falla, no añade llamadas a /api/ y avisa una sola vez', async ({ page }) => {
    const errores = [], llamadas = [];
    page.on('pageerror', e => errores.push(e.message)); page.on('request', r => { if (/\/api\//.test(r.url())) llamadas.push(r.url()); });
    await abrirApp(page, 'motion');
    await page.waitForTimeout(2600); // pasa la revisión del arranque (2 s después de abrir)
    const r = await page.evaluate(async () => {
      const C = await import('/src/services/copias.js'), t = document.getElementById('toast');
      const a = await C.hacerCopia(), visible1 = !t.hidden, texto = t.textContent;
      t.hidden = true; // ya lo ha visto
      const b = await C.hacerCopia(), visible2 = !t.hidden;
      return { a, b, visible1, texto, visible2, lista: await C.listarCopias() };
    });
    expect(r.a).toMatchObject({ ok: false, sinServidor: true }); expect(r.b).toMatchObject({ ok: false, sinServidor: true });
    expect(r.visible1).toBe(true); expect(r.texto).toContain('No hay copias de seguridad automáticas'); expect(r.visible2).toBe(false); expect(r.lista).toBeNull();
    // un servidor que contesta 404 (una versión vieja) es lo mismo
    await page.route('**/copias/indice.json', rt => rt.fulfill({ status: 404, body: '' }));
    expect(await page.evaluate(async () => (await import('/src/services/copias.js')).listarCopias())).toBeNull();
    // el menú lo explica, sin error
    await page.locator('#mod-motion').getByRole('button', { name: 'Archivo' }).click();
    await page.getByRole('menuitem', { name: 'Restaurar copia…' }).click();
    await expect(page.getByRole('dialog', { name: 'Restaurar copia' })).toContainText('No hay copias automáticas');
    expect(errores).toEqual([]);
    expect(llamadas).toHaveLength(1); // la única llamada a /api/ es la que ya hacía el editor al arrancar (¿hay servidor de Node?): las copias no añaden ninguna
  });

  test('con el servidor pero sin ninguna copia: lo dice y no ofrece nada que restaurar', async ({ page }) => {
    await puente(page, S); await abrirApp(page, 'motion');
    await page.locator('#mod-motion').getByRole('button', { name: 'Archivo' }).click();
    await page.getByRole('menuitem', { name: 'Restaurar copia…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Restaurar copia' });
    await expect(dlg).toContainText('Todavía no hay ninguna copia');
    await expect(dlg.getByRole('button', { name: 'Reemplazar todo' })).toHaveCount(0);
  });
});

/* ================= K.8: errores de exportación ================= */
test.describe('K.8 exportación: errores y sonido', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const Q = '?webcodecs=vp9'; // el Chromium de las pruebas no trae H.264
  /* exporta 0,5 s por código (sin vídeos reales) con el audio que se diga; devuelve la promesa para poder contestar a la pregunta mientras tanto */
  const exportar = (page, audio) => page.evaluate(async audioSrc => {
    const E = await import('/src/services/export.js');
    window.__desc = []; E.setDownloads({ async save({ filename }) { window.__desc.push(filename); return { status: 'saved' }; } });
    const cv = document.createElement('canvas'); cv.width = 160; cv.height = 90; const c = cv.getContext('2d'), estados = [];
    // eslint-disable-next-line no-new-func
    const audio = new Function('return (' + audioSrc + ')')();
    const r = await E.exportVideo({ canvas: cv, renderAt: t => { c.fillStyle = t < .2 ? '#e33' : '#3a3'; c.fillRect(0, 0, 160, 90); }, duration: .5, fps: 30, filename: 'prueba', onStatus: s => estados.push(s), onProgress: () => {}, audio });
    return { r, estados, desc: window.__desc };
  }, audio.toString());
  const sinSonido = '() => Promise.reject(Object.assign(new Error("x"), { sinSonido: "no se ha podido leer el audio del proyecto (prueba)" }))';

  test('si el sonido no se puede leer, avisa de por qué y pregunta antes de descargar', async ({ page }) => {
    await abrirApp(page, 'motion', { query: Q });
    // Cancelar: no se descarga nada
    let hecho = exportar(page, sinSonido);
    const dlg = page.getByRole('alertdialog', { name: 'Vídeo sin sonido' });
    await expect(dlg).toContainText('El vídeo saldría sin sonido porque no se ha podido leer el audio del proyecto (prueba).');
    await dlg.getByRole('button', { name: 'Cancelar' }).click();
    let r = await hecho; expect(r.r).toBe(false); expect(r.desc).toEqual([]); expect(r.estados.join('|')).toContain('Exportación cancelada: el vídeo habría salido sin sonido.');
    // Escape también es que no
    hecho = exportar(page, sinSonido); await expect(dlg).toBeVisible(); await page.keyboard.press('Escape');
    r = await hecho; expect(r.r).toBe(false); expect(r.desc).toEqual([]);
    // Descargar igualmente: sale el MP4 sin sonido
    hecho = exportar(page, sinSonido); await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Descargar igualmente' }).click();
    r = await hecho; expect(r.r).toBe(true); expect(r.desc).toEqual(['prueba.mp4']);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('si falta solo una parte del sonido, también avisa; y si todo va bien no pregunta nada', async ({ page }) => {
    await abrirApp(page, 'motion', { query: Q });
    const parte = '() => { const b = new AudioBuffer({ length: 24000, sampleRate: 48000, numberOfChannels: 2 }); b.omitidos = 2; return Promise.resolve(b); }';
    let hecho = exportar(page, parte);
    const dlg = page.getByRole('alertdialog', { name: 'Vídeo sin parte del sonido' });
    await expect(dlg).toContainText('El vídeo saldría sin parte del sonido porque 2 audios no se han podido leer y quedarían fuera.');
    await dlg.getByRole('button', { name: 'Descargar igualmente' }).click();
    let r = await hecho; expect(r.r).toBe(true); expect(r.desc).toEqual(['prueba.mp4']);
    // todo bien: sin pregunta
    hecho = exportar(page, '() => Promise.resolve(new AudioBuffer({ length: 24000, sampleRate: 48000, numberOfChannels: 2 }))');
    r = await hecho; expect(r.r).toBe(true); await expect(page.getByRole('alertdialog')).toHaveCount(0);
    // audio() lanza una excepción cualquiera: antes salía fuera del try (promesa rechazada sin mensaje); ahora es un error como los demás
    const errores = []; page.on('pageerror', e => errores.push(e.message));
    r = await exportar(page, '() => { throw new Error("se ha roto la mezcla"); }');
    expect(r.r).toBe(false); expect(r.desc).toEqual([]); expect(r.estados.at(-1)).toBe('Error al generar el vídeo: se ha roto la mezcla'); expect(errores).toEqual([]);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    // sin audio en el proyecto (audio: null): tampoco
    r = await page.evaluate(async () => { const E = await import('/src/services/export.js'); const cv = document.createElement('canvas'); cv.width = 160; cv.height = 90; const c = cv.getContext('2d'); return E.exportVideo({ canvas: cv, renderAt: () => { c.fillRect(0, 0, 160, 90); }, duration: .3, fps: 30, filename: 'mudo', onStatus: () => {}, onProgress: () => {}, audio: null }); });
    expect(r).toBe(true); await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('sin AudioEncoder el motivo es ese', async ({ page }) => {
    await page.addInitScript(() => { delete window.AudioEncoder; });
    await abrirApp(page, 'motion', { query: Q });
    const hecho = exportar(page, '() => Promise.resolve(new AudioBuffer({ length: 24000, sampleRate: 48000, numberOfChannels: 2 }))');
    const dlg = page.getByRole('alertdialog', { name: 'Vídeo sin sonido' });
    await expect(dlg).toContainText('este navegador no sabe codificar audio (no tiene AudioEncoder)');
    await dlg.getByRole('button', { name: 'Cancelar' }).click();
    const r = await hecho; expect(r.r).toBe(false); expect(r.desc).toEqual([]);
  });

  test('mixDoc: un audio puesto a propósito que no se lee lo dice; el de un vídeo sin pista de audio no es un fallo', async ({ page }) => {
    await abrirApp(page, 'motion', { query: Q });
    const r = await page.evaluate(async () => {
      const M = await import('/src/services/media.js'), A = await import('/src/services/audio.js');
      A.AUD.set('bueno1', { buffer: new AudioBuffer({ length: 48000, sampleRate: 48000, numberOfChannels: 1 }), peaks: new Float32Array(1) });
      const base = { dur: 3, fps: 30, layers: [] }, capa = (type, src) => ({ id: 'l' + src, type, src, start: 0, end: 1, from: 0, vol: 1 });
      const prueba = async doc => { try { const m = await M.mixDoc(doc, 3); return { mezcla: !!m, omitidos: m && m.omitidos || 0 }; } catch (e) { return { error: e.message, sinSonido: e.sinSonido }; } };
      return {
        todoBien: await prueba({ ...base, layers: [capa('audio', 'bueno1')] }),
        falta: await prueba({ ...base, layers: [capa('audio', 'noexiste1')] }),
        parte: await prueba({ ...base, layers: [capa('audio', 'bueno1'), capa('audio', 'noexiste2')] }),
        referencia: await prueba({ ...base, audio: { id: 'noexiste3', offset: 0, vol: 1, inExport: true }, layers: [] }),
        videoSinPista: await prueba({ ...base, layers: [capa('video', 'noexiste4')] }), // sin `silent`: suena por su cuenta, si tiene pista
      };
    });
    expect(r.todoBien).toEqual({ mezcla: true, omitidos: 0 });
    expect(r.falta.sinSonido).toContain('no se ha podido leer el audio del proyecto');
    expect(r.parte).toEqual({ mezcla: true, omitidos: 1 });
    expect(r.referencia.sinSonido).toContain('no se ha podido leer el audio del proyecto');
    expect(r.videoSinPista).toEqual({ mezcla: false, omitidos: 0 }); // nada de pregunta cada vez que se exporta un vídeo mudo
  });

  test('ExportPanel: una excepción sale en el estado y no deja la exportación a medias', async ({ page }) => {
    await abrirApp(page, 'motion', { query: Q });
    const errores = []; page.on('pageerror', e => errores.push(e.message));
    await page.evaluate(async () => { const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Prueba'); ed.T.setPlaying(false); ed.exportJob = () => { throw new Error('boom'); }; ed.openExport(); });
    const dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
    await dlg.getByRole('button', { name: /^Exportar vídeo MP4/ }).click();
    await expect(dlg.getByRole('status')).toContainText('Error al exportar: boom');
    await expect(dlg.getByRole('button', { name: /^Exportar vídeo MP4/ })).toBeEnabled(); // vuelve a poder exportar
    expect(await page.evaluate(() => window.__CS.MODS.motion._exportBusy)).toBe(false);
    expect(errores).toEqual([]);
  });

  test('ExportPanel: un fallo con el diálogo cerrado se avisa con un botón para volver a verlo', async ({ page }) => {
    await abrirApp(page, 'motion', { query: Q });
    await page.evaluate(async () => {
      const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Prueba'); ed.T.setPlaying(false);
      const orig = ed.exportJob.bind(ed);
      ed.exportJob = (k, o) => { const j = orig(k, o); j.prepare = () => new Promise(r => { window.__soltar = r; }); j.render = () => { throw new Error('fallo de prueba'); }; return j; };
      ed.openExport();
    });
    const dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
    await dlg.getByRole('button', { name: /^Exportar vídeo MP4/ }).click();
    await page.waitForFunction(() => !!window.__soltar);
    await page.keyboard.press('Escape'); // se cierra el diálogo y sigue la exportación: queda la barra de arriba
    await expect(page.locator('#mod-motion .topprog')).toBeVisible();
    await page.evaluate(() => window.__soltar());
    const toast = page.locator('#toast');
    await expect(toast).toContainText('Error al generar el vídeo: fallo de prueba');
    await toast.getByRole('button', { name: 'Ver' }).click();
    await expect(page.getByRole('dialog', { name: 'Exportar para DaVinci' }).getByRole('status')).toContainText('Error al generar el vídeo: fallo de prueba');
    await expect(page.locator('#mod-motion .topprog')).toBeHidden();
  });

  test('el nombre del archivo se limpia como el de la copia .json', async ({ page }) => {
    await abrirApp(page, 'motion', { query: Q });
    const r = await page.evaluate(async () => {
      const E = await import('/src/services/export.js'), desc = [];
      E.setDownloads({ async save({ filename }) { desc.push(filename); return { status: 'saved' }; } });
      const job = { kind: 'mp4', filename: 'mi/vídeo:1?*"<>|', fps: 30, from: 0, to: .3, size: [64, 36], scale: 1, render: c => { c.fillStyle = '#e33'; c.fillRect(0, 0, 64, 36); } };
      const ok = await E.runExportJob(job, { onStatus: () => {}, onProgress: () => {}, cancel: { requested: false } });
      await E.saveFile('a/b\\c:d.png', new Blob(['x']));
      return { ok, desc, limpio: [E.cleanName('..\\..\\x'), E.cleanName('///'), E.cleanName('  hola.  ')] };
    });
    expect(r.ok).toBe(true); expect(r.desc).toEqual(['mivídeo1.mp4', 'abcd.png']);
    expect(r.limpio).toEqual(['....x', 'exportacion', 'hola']);
  });
});
