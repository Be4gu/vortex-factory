// Fase P.5: micro de doble canal (L = Ana, R = acompañante). Detección con ffmpeg, «Separar canales» en Medios y las dos pistas vinculadas.
// Sin archivos de prueba creados: lógica pura con señales simuladas, servidor.mjs con el ffmpeg de mentira (tests/fixtures/motor-falso.cjs).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, json, nuevaAnimacion } = require('./servidor-simulado');

const CAN = require('../servidor/canales.cjs');
const APP = path.join(__dirname, '..');

test.describe('P.5 · detección de L/R distintos', () => {
  const ruido = (n, sem) => { let s = sem; return Float32Array.from({ length: n }, () => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 4294967296 - .5) * .4; }); };
  const N = CAN.HZ * 5;
  test('dos canales iguales (mono duplicado): no se sugiere', () => {
    const a = ruido(N, 1), r = CAN.comparar(a, Float32Array.from(a));
    expect(r.distintos).toBe(false); expect(r.corr).toBeGreaterThan(.99);
  });
  test('dos fuentes sin relación: se sugiere', () => {
    const r = CAN.comparar(ruido(N, 1), ruido(N, 7));
    expect(r.distintos).toBe(true); expect(Math.abs(r.corr)).toBeLessThan(.2);
  });
  test('misma señal con otro nivel (ganancia distinta): se sugiere por la diferencia de nivel', () => {
    const a = ruido(N, 3), b = Float32Array.from(a, v => v * .1);
    const r = CAN.comparar(a, b);
    expect(r.difDb).toBeGreaterThan(15); expect(r.distintos).toBe(true);
  });
  test('un canal vacío, los dos en silencio y un clip cortísimo', () => {
    expect(CAN.comparar(ruido(N, 3), new Float32Array(N)).distintos).toBe(true);
    expect(CAN.comparar(new Float32Array(N), new Float32Array(N)).distintos).toBe(false);
    expect(CAN.comparar(ruido(100, 3), ruido(100, 9)).distintos).toBe(false);
  });
  test('estéreo normal (casi igual con un poco de diferencia): no se sugiere', () => {
    const a = ruido(N, 5), b = ruido(N, 11), c = Float32Array.from(a, (v, i) => v * .95 + b[i] * .12);
    expect(CAN.comparar(a, c).distintos).toBe(false);
  });
});


test.describe('P.5 · servidor (motor falso)', () => {
  test.describe.configure({ mode: 'serial' });
  const PORT = 47641;
  let dir, proc, salida = '';
  const raiz = () => path.join(dir, 'app');
  const url = r => `http://127.0.0.1:${PORT}${r}`;
  test.beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-canales-'));
    for (const d of ['dist', 'inbox', 'biblioteca', 'medios']) fs.mkdirSync(path.join(raiz(), d), { recursive: true });
    fs.writeFileSync(path.join(raiz(), 'dist', 'index.html'), '<!doctype html>');
    fs.writeFileSync(path.join(raiz(), 'medios', 'toma_dual.mp4'), 'x'); fs.writeFileSync(path.join(raiz(), 'medios', 'toma.mp4'), 'x');
    proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: raiz(), BEAGU_PUERTO: String(PORT), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') }, windowsHide: true });
    proc.stdout.on('data', d => { salida += d; }); proc.stderr.on('data', d => { salida += d; });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(url('/api/estado'))).ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error('El servidor no arranca:\n' + salida);
  });
  test.afterAll(() => { try { proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(dir, { recursive: true, force: true }); });

  test('GET /api/canales: distingue y rechaza rutas fuera de medios/', async () => {
    expect((await (await fetch(url('/api/canales?archivo=medios/toma_dual.mp4'))).json()).distintos).toBe(true);
    expect((await (await fetch(url('/api/canales?archivo=medios/toma.mp4'))).json()).distintos).toBe(false);
    expect((await fetch(url('/api/canales?archivo=servidor.mjs'))).status).toBe(404);
    expect((await fetch(url('/api/canales?archivo=medios/../servidor.mjs'))).status).toBe(404);
  });
  test('POST /api/canales/separar: crea medios/<nombre>-izq.m4a y -der.m4a', async () => {
    const r = await fetch(url('/api/canales/separar'), { method: 'POST', body: JSON.stringify({ archivo: 'medios/toma_dual.mp4' }) });
    expect(r.status).toBe(202);
    const { trabajo } = await r.json();
    let t; for (let i = 0; i < 100; i++) { t = await (await fetch(url('/api/trabajos/' + trabajo))).json(); if (t.estado !== 'en curso') break; await new Promise(x => setTimeout(x, 50)); }
    expect(t.estado).toBe('listo');
    expect(t.resultado.izquierdo).toEqual({ id: 'toma_dual-izq', archivo: 'medios/toma_dual-izq.m4a' });
    expect(t.resultado.derecho.archivo).toBe('medios/toma_dual-der.m4a');
    expect(fs.readFileSync(path.join(raiz(), 'medios', 'toma_dual-izq.m4a'), 'utf8')).toBe('M4A IZQUIERDO');
    expect(fs.readFileSync(path.join(raiz(), 'medios', 'toma_dual-der.m4a'), 'utf8')).toBe('M4A DERECHO');
    expect(fs.readdirSync(path.join(raiz(), 'medios')).some(f => f.includes('.part'))).toBe(false);
    expect((await fetch(url('/api/canales/separar'), { method: 'POST', body: JSON.stringify({ archivo: 'dist/index.html' }) })).status).toBe(404);
  });
});

test.describe('P.5 · app: Separar canales y dos capas vinculadas', () => {
  test('la acción solo sale si L y R son distintos; separa y al insertar entran las dos pistas vinculadas', async ({ page }) => {
    const errores = []; page.on('pageerror', e => errores.push(e.message));
    await page.route(/\/api\/estado$/, r => json(r, ESTADO));
    await page.route(/\/api\/canales\?/, r => json(r, new URL(r.request().url()).searchParams.get('archivo').includes('dual')
      ? { canales: 2, rmsL: -20, rmsR: -31, difDb: 11, corr: .05, distintos: true, motivo: 'poca correlación entre canales' }
      : { canales: 2, rmsL: -20, rmsR: -20, difDb: 0, corr: 1, distintos: false, motivo: 'los dos canales son casi iguales' }));
    const pedidos = [];
    await page.route(/\/api\/canales\/separar$/, r => { pedidos.push(JSON.parse(r.request().postData())); return json(r, { trabajo: 'abcdef012345' }, 202); });
    await page.route(/\/api\/trabajos\//, r => json(r, { id: 'x', estado: 'listo', progreso: 1, resultado: { dur: 4, izquierdo: { id: 'toma_dual-izq', archivo: 'medios/toma_dual-izq.m4a' }, derecho: { id: 'toma_dual-der', archivo: 'medios/toma_dual-der.m4a' } } }));
    await page.route(/\/medios\//, r => r.fulfill({ status: 404, body: '' }));
    await abrirApp(page, 'motion');
    await nuevaAnimacion(page);
    await page.evaluate(() => {
      const ed = window.__CS.MODS.motion;
      ed.doc.media = [
        { id: 'toma_dual', kind: 'video', name: 'toma_dual.mp4', w: 1920, h: 1080, dur: 4, file: 'medios/toma_dual.mp4' },
        { id: 'toma_normal', kind: 'video', name: 'toma_normal.mp4', w: 1920, h: 1080, dur: 4, file: 'medios/toma_normal.mp4' },
      ];
      ed.renderPool();
    });
    const boton = page.getByRole('button', { name: /Separar los canales de toma_dual/ });
    await expect(boton).toBeVisible();
    await expect(page.getByRole('button', { name: /Separar los canales de toma_normal/ })).toHaveCount(0);
    await boton.click();
    await expect.poll(() => page.evaluate(() => window.__CS.MODS.motion.doc.media.length)).toBe(4);
    expect(pedidos).toEqual([{ archivo: 'medios/toma_dual.mp4' }]);
    const m = await page.evaluate(() => window.__CS.MODS.motion.doc.media.filter(x => x.canal));
    expect(m).toEqual([
      expect.objectContaining({ id: 'toma_dual-izq', kind: 'audio', canal: 'L', par: 'toma_dual-der', file: 'medios/toma_dual-izq.m4a', dur: 4 }),
      expect.objectContaining({ id: 'toma_dual-der', kind: 'audio', canal: 'R', par: 'toma_dual-izq', file: 'medios/toma_dual-der.m4a' }),
    ]);
    await expect(page.getByRole('button', { name: /Separar los canales de toma_dual/ })).toHaveCount(0); // ya separado
    // se guardan con el proyecto
    const guardado = await page.evaluate(() => window.__CS.normalizeScene(JSON.parse(JSON.stringify(window.__CS.MODS.motion.doc)), 'motion').media.filter(x => x.canal).map(x => [x.id, x.canal, x.par]));
    expect(guardado).toEqual([['toma_dual-izq', 'L', 'toma_dual-der'], ['toma_dual-der', 'R', 'toma_dual-izq']]);
    // insertar el canal derecho: entran los dos, en dos pistas de audio distintas y vinculados
    const capas = await page.evaluate(() => {
      const ed = window.__CS.MODS.motion; ed.placeMedia(ed.mediaItem('toma_dual-der'), { t: 0 });
      return ed.doc.layers.filter(L => L.type === 'audio').map(L => ({ src: L.src, link: L.link, track: L.track, start: L.start }));
    });
    expect(capas.map(c => c.src)).toEqual(['toma_dual-izq', 'toma_dual-der']);
    expect(capas[0].link).toBeTruthy(); expect(capas[0].link).toBe(capas[1].link);
    expect(capas[0].track).not.toBe(capas[1].track);
    expect(errores).toEqual([]);
  });
});
