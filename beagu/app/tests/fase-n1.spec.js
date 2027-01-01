// Fase N.1 (04/11/2026): el sonido de un vídeo carga en segundo plano y su onda la saca el servidor con ffmpeg (medios/picos/),
// sin decodificar el vídeo entero en el navegador. «Sin audio» y «no se pudo leer» se distinguen. Motor falso (tests/fixtures/motor-falso.cjs).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, json, nuevaAnimacion } = require('./servidor-simulado');

const APP = path.join(__dirname, '..');
function arrancar(puerto) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fn1-')), app = path.join(d, 'app');
  fs.mkdirSync(path.join(app, 'dist'), { recursive: true }); fs.writeFileSync(path.join(app, 'dist', 'index.html'), '<!doctype html>HOLA');
  const proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: app, BEAGU_PUERTO: String(puerto), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') }, windowsHide: true });
  let salida = ''; proc.stdout.on('data', x => { salida += x; }); proc.stderr.on('data', x => { salida += x; });
  return { dir: d, medios: path.join(app, 'medios'), proc, puerto, salida: () => salida, url: p => `http://127.0.0.1:${puerto}${p}` };
}
async function listo(S) {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(S.url('/api/estado'))).ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
  throw new Error('El servidor no arranca:\n' + S.salida());
}
const post = (S, ruta, cuerpo, tipo = 'application/json') => fetch(S.url(ruta), { method: 'POST', headers: { 'Content-Type': tipo, Origin: `http://127.0.0.1:${S.puerto}` }, body: cuerpo });
async function trabajo(S, id) {
  for (let i = 0; i < 100; i++) { const t = await (await fetch(S.url('/api/trabajos/' + id))).json(); if (t.estado !== 'en curso') return t; await new Promise(r => setTimeout(r, 100)); }
  throw new Error('el trabajo no termina');
}
const subir = async (S, nombre) => { const id = nombre.replace(/\W/g, '').slice(0, 20) + 'abcd'; const r = await post(S, `/api/medios?id=${id}&nombre=${nombre}&convertir=no`, 'VIDEO', 'application/octet-stream'); return (await r.json()).archivo; };

test.describe('N.1 servidor: onda del sonido con ffmpeg', () => {
  test.describe.configure({ mode: 'serial' });
  let S;
  test.beforeAll(async () => { S = arrancar(47661); await listo(S); });
  test.afterAll(() => { try { S.proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(S.dir, { recursive: true, force: true }); });

  test('saca la onda, el sonido aparte y la guarda en medios/picos/; la segunda vez sale de la caché', async () => {
    const archivo = await subir(S, 'charla.mp4');
    const r1 = await post(S, '/api/picos', JSON.stringify({ archivo })), j1 = await r1.json();
    expect(r1.status).toBe(202);
    const t1 = await trabajo(S, j1.trabajo);
    expect(t1.estado).toBe('listo');
    expect(t1.resultado).toMatchObject({ tieneAudio: true, pps: 100, cache: false, audio: expect.stringMatching(/^medios\/picos\/.*\.m4a$/) });
    expect(t1.resultado.mn.length).toBe(400); expect(Math.max(...t1.resultado.mx)).toBeGreaterThan(50);
    expect(fs.existsSync(path.join(S.medios, 'picos'))).toBe(true);
    expect(fs.existsSync(path.join(S.dir, 'app', t1.resultado.audio))).toBe(true);
    const t2 = await trabajo(S, (await (await post(S, '/api/picos', JSON.stringify({ archivo }))).json()).trabajo);
    expect(t2.resultado.cache).toBe(true);
  });

  test('un vídeo mudo es «sin audio» (no un error); uno ilegible sí falla con su motivo', async () => {
    const mudo = await subir(S, 'mudo.mp4');
    const t = await trabajo(S, (await (await post(S, '/api/picos', JSON.stringify({ archivo: mudo }))).json()).trabajo);
    expect(t.estado).toBe('listo'); expect(t.resultado).toMatchObject({ tieneAudio: false });
    const mal = await subir(S, 'ilegible.mp4');
    const e = await trabajo(S, (await (await post(S, '/api/picos', JSON.stringify({ archivo: mal }))).json()).trabajo);
    expect(e.estado).toBe('error'); expect(e.error).toContain('no ha podido leer el sonido');
  });

  test('solo archivos de medios/', async () => {
    expect((await post(S, '/api/picos', JSON.stringify({ archivo: 'package.json' }))).status).toBe(404);
    expect((await post(S, '/api/picos', JSON.stringify({ archivo: 'medios/../package.json' }))).status).toBe(404);
  });
});

/* ---------- la app: la onda llega al instante, el sonido se lee después y los estados se distinguen ---------- */
function wavBytes() { // 1 s de tono a 8 kHz, mono, 16 bits
  const n = 8000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 8)), 44 + i * 2);
  return b;
}
test('N.1 app: ensureWave devuelve la onda del servidor sin decodificar el vídeo; luego el sonido pasa a «ok»', async ({ page }) => {
  const pedidos = [];
  await page.route(/\/api\/estado$/, r => json(r, ESTADO));
  await page.route(/\/api\/picos$/, r => { pedidos.push(r.request().postDataJSON().archivo); return json(r, { trabajo: 'aaaaaaaaaaaa' }, 202); });
  await page.route(/\/api\/trabajos\/aaaaaaaaaaaa$/, r => json(r, { id: 'a', estado: 'listo', progreso: 1, resultado: { tieneAudio: true, pps: 100, mn: Array(300).fill(-60), mx: Array(300).fill(60), audio: 'medios/picos/v1.m4a' } }));
  let pidioVideo = false;
  await page.route(/\/medios\/picos\/v1\.m4a$/, r => r.fulfill({ status: 200, contentType: 'audio/wav', body: wavBytes() }));
  await page.route(/\/medios\/v1\.mp4$/, r => { pidioVideo = true; return r.fulfill({ status: 200, contentType: 'video/mp4', body: 'NO' }); });
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const A = await import('/src/services/audio.js'), S = await import('/src/services/servidor.js');
    await S.servidorNode(true);
    const t0 = performance.now(), onda = await A.ensureWave('v1', 'medios/v1.mp4'), ms = performance.now() - t0;
    const antes = { estado: A.estadoSonido('v1'), buffer: !!(A.AUD.get('v1')), tiene: A.tieneSonido('v1'), cols: A.waveColumns(onda, 0, 2, 4) };
    for (let i = 0; i < 50 && A.estadoSonido('v1') !== 'ok'; i++) await new Promise(r => setTimeout(r, 100));
    return { ms, antes, ahora: A.estadoSonido('v1'), dur: A.AUD.get('v1') && A.AUD.get('v1').buffer.duration, serverWave: !!onda.cols };
  });
  expect(pedidos).toEqual(['medios/v1.mp4']);
  expect(r.serverWave).toBe(true);
  expect(r.antes).toMatchObject({ estado: 'cargando', buffer: false, tiene: true });
  expect(r.antes.cols[0]).toBeCloseTo(-60 / 127, 2); expect(r.antes.cols[1]).toBeCloseTo(60 / 127, 2);
  expect(r.ahora).toBe('ok'); expect(r.dur).toBeCloseTo(1, 1);
  expect(pidioVideo, 'el vídeo entero no se descarga para decodificar el sonido').toBe(false);
});

test('N.1 app: «sin audio» y «no se pudo leer» son estados distintos, con su texto en el panel de medios', async ({ page }) => {
  await page.route(/\/api\/estado$/, r => json(r, ESTADO));
  await page.route(/\/api\/picos$/, r => json(r, { trabajo: r.request().postDataJSON().archivo.includes('mudo') ? 'bbbbbbbbbbbb' : 'cccccccccccc' }, 202));
  await page.route(/\/api\/trabajos\/bbbbbbbbbbbb$/, r => json(r, { id: 'b', estado: 'listo', progreso: 1, resultado: { tieneAudio: false } }));
  await page.route(/\/api\/trabajos\/cccccccccccc$/, r => json(r, { id: 'c', estado: 'listo', progreso: 1, resultado: { tieneAudio: true, pps: 100, mn: [0, 0], mx: [1, 1], audio: 'medios/picos/roto.m4a' } }));
  await page.route(/\/medios\/picos\/roto\.m4a$/, r => r.fulfill({ status: 200, contentType: 'audio/mp4', body: 'esto no es audio' }));
  await abrirApp(page, 'motion'); await nuevaAnimacion(page);
  await page.evaluate(async () => {
    const A = await import('/src/services/audio.js'), S = await import('/src/services/servidor.js'), ed = window.__CS.MODS.motion;
    await S.servidorNode(true);
    ed.doc.media = [{ id: 'mudo1', kind: 'video', name: 'mudo.mp4', w: 160, h: 90, dur: 3, file: 'medios/mudo.mp4' }, { id: 'roto1', kind: 'video', name: 'roto.mp4', w: 160, h: 90, dur: 3, file: 'medios/roto.mp4' }];
    await A.ensureWave('mudo1', 'medios/mudo.mp4'); await A.ensureWave('roto1', 'medios/roto.mp4');
    for (let i = 0; i < 50 && A.estadoSonido('roto1') !== 'error'; i++) await new Promise(r => setTimeout(r, 100));
    ed.renderPool();
  });
  const est = await page.evaluate(async () => { const A = await import('/src/services/audio.js'); return [A.estadoSonido('mudo1'), A.estadoSonido('roto1')]; });
  expect(est).toEqual(['sin', 'error']);
  await expect(page.getByText('Sin audio', { exact: true })).toBeVisible();
  await expect(page.getByText('No se pudo leer el audio')).toBeVisible();
});
