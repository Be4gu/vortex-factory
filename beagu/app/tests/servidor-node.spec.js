// Mejora H.1: servidor local en Node (servidor.mjs). Se arranca de verdad, en una carpeta temporal, con un ffmpeg de mentira
// (tests/fixtures/motor-falso.cjs): no hace falta ffmpeg ni vídeos reales.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');

const APP = path.join(__dirname, '..');
const PORT = 47633;
test.describe.configure({ mode: 'serial' });

let dir, proc, salida = '';
const raiz = () => path.join(dir, 'app');
function arrancar(env = {}, port = PORT) {
  const p = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: raiz(), BEAGU_PUERTO: String(port), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs'), ...env }, windowsHide: true });
  p.stdout.on('data', d => { salida += d; }); p.stderr.on('data', d => { salida += d; });
  return p;
}
const listo = async (port = PORT) => { for (let i = 0; i < 100; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/api/estado`); if (r.ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); } throw new Error('El servidor no arranca:\n' + salida); };
/* petición con la ruta tal cual (fetch la normalizaría) y cabeceras a medida */
function pedir(ruta, { method = 'GET', headers = {}, body = null, port = PORT } = {}) {
  return new Promise((resolve, reject) => {
    const rq = http.request({ host: '127.0.0.1', port, path: ruta, method, headers: { Host: `localhost:${port}`, ...headers } }, res => {
      const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    rq.on('error', reject); if (body) rq.write(body); rq.end();
  });
}
const texto = r => r.body.toString('utf8');

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-servidor-'));
  fs.mkdirSync(path.join(raiz(), 'dist', 'assets'), { recursive: true }); fs.mkdirSync(path.join(raiz(), 'inbox'), { recursive: true });
  fs.mkdirSync(path.join(raiz(), 'biblioteca'), { recursive: true }); fs.mkdirSync(path.join(raiz(), 'medios'), { recursive: true });
  fs.writeFileSync(path.join(raiz(), 'dist', 'index.html'), '<!doctype html><title>Beagu</title>HOLA');
  fs.writeFileSync(path.join(raiz(), 'dist', 'assets', 'a.js'), 'console.log(1)');
  fs.writeFileSync(path.join(raiz(), 'inbox', 'escena.json'), '{"tipo":"animacion"}');
  fs.writeFileSync(path.join(raiz(), 'biblioteca', 'index.json'), '{"items":[]}');
  fs.writeFileSync(path.join(raiz(), 'medios', 'clip.mp4'), Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256)));
  fs.writeFileSync(path.join(raiz(), 'servidor.mjs'), 'SECRETO DE LA APP'); // fuera de dist/, inbox/, biblioteca/ y medios/
  fs.writeFileSync(path.join(dir, 'secreto.txt'), 'FUERA DE LA APP');
  proc = arrancar(); await listo();
});
test.afterAll(() => { try { proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(dir, { recursive: true, force: true }); });

test('sirve dist/, inbox/, biblioteca/ y medios/ y dice qué sabe hacer', async () => {
  const idx = await pedir('/'); expect(idx.status).toBe(200); expect(idx.headers['content-type']).toContain('text/html'); expect(texto(idx)).toContain('HOLA');
  expect(texto(await pedir('/assets/a.js'))).toBe('console.log(1)');
  expect(texto(await pedir('/inbox/escena.json'))).toContain('animacion');
  expect(texto(await pedir('/biblioteca/index.json'))).toContain('items');
  expect((await pedir('/no-existe.js')).status).toBe(404);
  const est = JSON.parse(texto(await pedir('/api/estado')));
  expect(est).toMatchObject({ servidor: 'beagu-node', version: 1, ffmpeg: true });
  expect((await pedir('/api/nada')).status).toBe(404);
});

test('no sale de las carpetas de la app: sin «..», sin otras unidades ni flujos de Windows', async () => {
  const malas = ['/../servidor.mjs', '/..%2fservidor.mjs', '/%2e%2e/servidor.mjs', '/inbox/../servidor.mjs', '/inbox/..%2f..%2fsecreto.txt', '/inbox/..%5c..%5csecreto.txt',
    '/medios/../../secreto.txt', '/inbox/%2e%2e/%2e%2e/secreto.txt', '/dist/../servidor.mjs', '/servidor.mjs', '/inbox/escena.json::$DATA', '/inbox/escena.json:flujo', '/C:/Windows/win.ini',
    '/inbox//..//servidor.mjs', '/medios/%00.mp4', '/%'];
  for (const m of malas) {
    const r = await pedir(m);
    expect(texto(r), m).not.toContain('SECRETO'); expect(texto(r), m).not.toContain('FUERA DE LA APP'); expect(r.status, m).not.toBe(200);
  }
  // una carpeta no es un archivo
  expect((await pedir('/inbox')).status).not.toBe(200);
});

test('los vídeos de medios/ admiten Range (el navegador salta dentro del archivo)', async () => {
  const r = await pedir('/medios/clip.mp4', { headers: { Range: 'bytes=10-19' } });
  expect(r.status).toBe(206); expect(r.headers['content-range']).toBe('bytes 10-19/1000'); expect(r.headers['content-type']).toBe('video/mp4'); expect([...r.body]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  const fin = await pedir('/medios/clip.mp4', { headers: { Range: 'bytes=-5' } }); expect(fin.status).toBe(206); expect(fin.body.length).toBe(5);
  const abierto = await pedir('/medios/clip.mp4', { headers: { Range: 'bytes=990-' } }); expect(abierto.body.length).toBe(10);
  expect((await pedir('/medios/clip.mp4', { headers: { Range: 'bytes=5000-6000' } })).status).toBe(416);
  const todo = await pedir('/medios/clip.mp4'); expect(todo.status).toBe(200); expect(todo.headers['accept-ranges']).toBe('bytes'); expect(todo.body.length).toBe(1000);
  expect((await pedir('/medios/clip.mp4', { method: 'HEAD' })).headers['content-length']).toBe('1000');
});

test('solo se puede escribir inbox/proyectos.json, de la propia app y de hasta 300 KB', async () => {
  const ok = await pedir('/inbox/proyectos.json', { method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${PORT}`, 'Content-Length': '17' }, body: '{"proyectos":[1]}' });
  expect(ok.status).toBe(204); expect(fs.readFileSync(path.join(raiz(), 'inbox', 'proyectos.json'), 'utf8')).toBe('{"proyectos":[1]}');
  expect(fs.existsSync(path.join(raiz(), 'inbox', 'proyectos.json.tmp'))).toBe(false);
  const grande = await pedir('/inbox/proyectos.json', { method: 'PUT', body: Buffer.alloc(300001, 'a') }); expect(grande.status).toBe(403);
  const otro = await pedir('/inbox/otra.json', { method: 'PUT', body: '{}' }); expect(otro.status).toBe(403);
  const fuera = await pedir('/inbox/../servidor.mjs', { method: 'PUT', body: '{}' }); expect(fuera.status).toBe(403);
  const vacio = await pedir('/inbox/proyectos.json', { method: 'PUT' }); expect(vacio.status).toBe(403);
  expect(fs.readFileSync(path.join(raiz(), 'servidor.mjs'), 'utf8')).toBe('SECRETO DE LA APP');
  expect((await pedir('/inbox/escena.json', { method: 'DELETE' })).status).toBe(405);
});

test('solo atiende a la propia app: otro nombre de equipo o otra web que escribe desde el navegador, no', async () => {
  expect((await pedir('/', { headers: { Host: 'evil.example:47633' } })).status).toBe(403);
  expect((await pedir('/api/estado', { headers: { Host: 'localhost' } })).status).toBe(403);
  const subida = '/api/medios?id=origen01&nombre=a.mp4';
  expect((await pedir(subida, { method: 'POST', headers: { Origin: 'http://evil.example' }, body: 'x' })).status).toBe(403);
  expect((await pedir(subida, { method: 'POST', headers: { Origin: 'null' }, body: 'x' })).status).toBe(403);
  expect((await pedir(subida, { method: 'POST', headers: { 'Sec-Fetch-Site': 'cross-site' }, body: 'x' })).status).toBe(403);
  expect((await pedir('/inbox/proyectos.json', { method: 'PUT', headers: { Origin: 'http://evil.example' }, body: '{}' })).status).toBe(403);
  expect(fs.existsSync(path.join(raiz(), 'medios', 'origen01.mp4'))).toBe(false);
  // la propia app sí
  expect((await pedir('/api/estado', { headers: { Host: `127.0.0.1:${PORT}` } })).status).toBe(200);
});

test('subir un medio lo guarda en medios/ y solo admite vídeos y audios con un id limpio', async () => {
  const origen = { Origin: `http://localhost:${PORT}`, 'Content-Type': 'application/octet-stream' };
  const r = await pedir('/api/medios?id=video001&nombre=' + encodeURIComponent('Mi vídeo.MP4'), { method: 'POST', headers: origen, body: 'CONTENIDO DEL VIDEO' });
  expect(r.status).toBe(200); expect(JSON.parse(texto(r))).toMatchObject({ id: 'video001', archivo: 'medios/video001.mp4', bytes: 19, convertido: false });
  expect(texto(await pedir('/medios/video001.mp4'))).toBe('CONTENIDO DEL VIDEO');
  expect(fs.readdirSync(path.join(raiz(), 'medios')).some(f => /subiendo|origen|part/.test(f))).toBe(false);
  expect((await pedir('/api/medios?id=video001&nombre=otro.mp4', { method: 'POST', headers: origen, body: 'x' })).status).toBe(409);
  expect((await pedir('/api/medios?id=audio001&nombre=voz.wav', { method: 'POST', headers: origen, body: 'RIFF' })).status).toBe(200);
  expect((await pedir('/api/medios?id=prog0001&nombre=virus.exe', { method: 'POST', headers: origen, body: 'x' })).status).toBe(415);
  expect((await pedir('/api/medios?id=prog0002&nombre=foto.png', { method: 'POST', headers: origen, body: 'x' })).status).toBe(415);
  for (const id of ['..%2f..%2fmal', 'a', '..', 'a/b', 'a%5Cb']) expect((await pedir(`/api/medios?id=${id}&nombre=x.mp4`, { method: 'POST', headers: origen, body: 'x' })).status, id).toBe(400);
  expect((await pedir('/api/medios?id=vacio001&nombre=x.mp4', { method: 'POST', headers: origen })).status).toBe(400);
  expect(fs.existsSync(path.join(dir, 'mal.mp4'))).toBe(false);
});

test('convertir un .mov: la subida se convierte en segundo plano, con progreso, y deja un MP4 en medios/', async () => {
  const origen = { Origin: `http://localhost:${PORT}` };
  const r = await pedir('/api/medios?id=iphone01&nombre=IMG_0001.MOV&convertir=video', { method: 'POST', headers: origen, body: 'HEVC' });
  expect(r.status).toBe(202); const { trabajo, archivo } = JSON.parse(texto(r)); expect(archivo).toBe('medios/iphone01.mp4');
  let t; for (let i = 0; i < 100; i++) { t = JSON.parse(texto(await pedir('/api/trabajos/' + trabajo))); if (t.estado !== 'en curso') break; await new Promise(x => setTimeout(x, 50)); }
  expect(t).toMatchObject({ estado: 'listo', progreso: 1, resultado: { id: 'iphone01', archivo: 'medios/iphone01.mp4', convertido: true, dur: 4 } });
  expect(texto(await pedir('/medios/iphone01.mp4'))).toBe('MP4 CONVERTIDO');
  // la copia subida se borra al terminar (es del propio servidor); el original del usuario no se toca
  expect(fs.readdirSync(path.join(raiz(), 'medios')).filter(f => f.startsWith('iphone01'))).toEqual(['iphone01.mp4']);
  // un audio que el navegador no abre pasa a M4A
  const a = JSON.parse(texto(await pedir('/api/medios?id=voz0001&nombre=nota.opus&convertir=audio', { method: 'POST', headers: origen, body: 'OPUS' })));
  for (let i = 0; i < 100; i++) { t = JSON.parse(texto(await pedir('/api/trabajos/' + a.trabajo))); if (t.estado !== 'en curso') break; await new Promise(x => setTimeout(x, 50)); }
  expect(t.resultado.archivo).toBe('medios/voz0001.m4a');
});

test('si ffmpeg falla el trabajo da error y no deja restos; un trabajo largo se puede cancelar', async () => {
  const origen = { Origin: `http://localhost:${PORT}` };
  const f = JSON.parse(texto(await pedir('/api/medios?id=falla001&nombre=falla.mov&convertir=video', { method: 'POST', headers: origen, body: 'x' })));
  let t; for (let i = 0; i < 100; i++) { t = JSON.parse(texto(await pedir('/api/trabajos/' + f.trabajo))); if (t.estado !== 'en curso') break; await new Promise(x => setTimeout(x, 50)); }
  expect(t.estado).toBe('error'); expect(t.error).toContain('ffmpeg ha fallado');
  const l = JSON.parse(texto(await pedir('/api/medios?id=lento001&nombre=lento.mov&convertir=video', { method: 'POST', headers: origen, body: 'x' })));
  await new Promise(x => setTimeout(x, 150));
  expect((await pedir(`/api/trabajos/${l.trabajo}/cancelar`, { method: 'POST', headers: origen })).status).toBe(200);
  for (let i = 0; i < 100; i++) { t = JSON.parse(texto(await pedir('/api/trabajos/' + l.trabajo))); if (t.estado !== 'en curso') break; await new Promise(x => setTimeout(x, 50)); }
  expect(t.estado).toBe('cancelado');
  expect(fs.readdirSync(path.join(raiz(), 'medios')).filter(x => /falla001|lento001/.test(x))).toEqual([]);
  expect((await pedir('/api/trabajos/000000000000')).status).toBe(404);
});

test('transcribir: solo archivos de medios/, en segundo plano, con progreso, de uno en uno y cancelable', async () => {
  const origen = { Origin: `http://localhost:${PORT}`, 'Content-Type': 'application/json' };
  const pedirT = (body, port = PORT) => pedir('/api/transcribir', { method: 'POST', headers: origen, body: JSON.stringify(body), port });
  const esperar = async id => { let t; for (let i = 0; i < 200; i++) { t = JSON.parse(texto(await pedir('/api/trabajos/' + id))); if (t.estado !== 'en curso') break; await new Promise(x => setTimeout(x, 40)); } return t; };
  expect(JSON.parse(texto(await pedir('/api/estado'))).whisper).toMatchObject({ listo: true, modelo: 'large-v3' });
  // solo lo que hay en medios/
  for (const archivo of ['inbox/escena.json', 'servidor.mjs', '../secreto.txt', 'medios/../servidor.mjs', 'medios/no-existe.mp4', 'C:/Windows/win.ini', '', undefined]) expect((await pedirT({ archivo })).status, String(archivo)).toBe(404);
  expect((await pedir('/api/transcribir', { method: 'POST', headers: { Origin: 'http://evil.example' }, body: '{"archivo":"medios/clip.mp4"}' })).status).toBe(403);
  // una transcripción: queda "en curso" y acaba con las frases y las palabras
  const r = await pedirT({ archivo: 'medios/clip.mp4', desde: 10, hasta: 20 }); expect(r.status).toBe(202);
  const t = await esperar(JSON.parse(texto(r)).trabajo);
  expect(t).toMatchObject({ estado: 'listo', progreso: 1, resultado: { idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', desde: 10 } });
  expect(t.resultado.frases[0]).toMatchObject({ texto: 'Hola a todos, bienvenidos.', desde: 10.5 }); expect(t.resultado.frases[0].palabras).toHaveLength(4);
  // dos a la vez: la segunda espera a la primera; cancelar la que espera la quita sin tocar la primera
  fs.writeFileSync(path.join(raiz(), 'medios', 'lento.mp4'), 'x');
  const a = JSON.parse(texto(await pedirT({ archivo: 'medios/lento.mp4' }))).trabajo, b = JSON.parse(texto(await pedirT({ archivo: 'medios/clip.mp4' }))).trabajo;
  await new Promise(x => setTimeout(x, 150));
  expect(JSON.parse(texto(await pedir('/api/trabajos/' + b))).mensaje).toBe('En cola');
  expect((await pedir(`/api/trabajos/${b}/cancelar`, { method: 'POST', headers: origen })).status).toBe(200);
  expect((await esperar(b)).estado).toBe('cancelado');
  expect(JSON.parse(texto(await pedir('/api/trabajos/' + a))).estado).toBe('en curso');
  await pedir(`/api/trabajos/${a}/cancelar`, { method: 'POST', headers: origen }); expect((await esperar(a)).estado).toBe('cancelado');
  // si Whisper falla, el trabajo da error con su texto
  fs.writeFileSync(path.join(raiz(), 'medios', 'falla.mp4'), 'x');
  expect(await esperar(JSON.parse(texto(await pedirT({ archivo: 'medios/falla.mp4' }))).trabajo)).toMatchObject({ estado: 'error', error: expect.stringContaining('Whisper ha fallado') });
});

test('sin Whisper instalado, transcribir lo explica y /api/estado lo dice', async () => {
  const p2 = arrancar({ FALSO_SIN_WHISPER: '1' }, PORT + 3); await listo(PORT + 3);
  try {
    expect(JSON.parse(texto(await pedir('/api/estado', { port: PORT + 3 }))).whisper).toMatchObject({ listo: false, motivo: expect.stringContaining('modelo') });
    const r = await pedir('/api/transcribir', { port: PORT + 3, method: 'POST', headers: { Origin: `http://localhost:${PORT + 3}` }, body: '{"archivo":"medios/clip.mp4"}' });
    expect(r.status).toBe(501); expect(texto(r)).toContain('modelo');
  } finally { p2.kill(); }
});

test('sin ffmpeg, convertir da un aviso claro y lo demás sigue funcionando', async () => {
  const p2 = arrancar({ FALSO_SIN_FFMPEG: '1' }, PORT + 1); await listo(PORT + 1);
  try {
    expect(JSON.parse(texto(await pedir('/api/estado', { port: PORT + 1 }))).ffmpeg).toBe(false);
    const r = await pedir('/api/medios?id=sinff001&nombre=a.mov&convertir=video', { port: PORT + 1, method: 'POST', headers: { Origin: `http://localhost:${PORT + 1}` }, body: 'x' });
    expect(r.status).toBe(501); expect(texto(r)).toContain('ffmpeg');
    expect((await pedir('/api/medios?id=sinff002&nombre=a.mp4', { port: PORT + 1, method: 'POST', headers: { Origin: `http://localhost:${PORT + 1}` }, body: 'x' })).status).toBe(200);
  } finally { p2.kill(); }
});

test('un segundo servidor en el mismo puerto sale sin error (la ventana ya está abierta)', async () => {
  const p2 = arrancar(); const code = await new Promise(r => p2.on('exit', r));
  expect(code).toBe(0);
  expect((await pedir('/api/estado')).status).toBe(200); // el primero sigue en marcha
});

test('si el servidor de Node no puede arrancar sale con un error', async () => {
  const p2 = arrancar({ BEAGU_CARPETA: path.join(dir, 'no-existe') }, PORT + 2); const code = await new Promise(r => p2.on('exit', r));
  expect(code).not.toBe(0);
});

