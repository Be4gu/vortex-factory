// Fase P (03/11/2026): P.2 filtro de alucinaciones de Whisper, P.3 tomas falsas y muletillas, P.1 transcribir una carpeta y O.10 pre-montaje a DaVinci.
// Lógica pura con transcripciones simuladas; nada de vídeos de nadie.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { ESTADO, hacerMp4, json, nuevaAnimacion, simularServidor } = require('./servidor-simulado');

process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(path.join(__dirname, '..', 'conector', 'server', 'index.js'));
// el conector guarda en memoria el Whisper que cargó la primera vez (real o de mentira): se descarta al empezar y al acabar para no mezclarse con las demás specs del mismo proceso
const olvidarConector = () => { try { delete require.cache[require.resolve(path.join(__dirname, '..', 'conector', 'server', 'index.js'))]; } catch (e) { /* no estaba cargado */ } };
test.beforeAll(olvidarConector); test.afterAll(olvidarConector);
const AL = require('../servidor/alucinaciones.cjs');
const TR = require('../servidor/transcripciones.cjs');
const TOM = require('../servidor/tomas.cjs');


/** palabras con tiempo: cada texto de `partes` es una frase; `pausa` segundos entre frases; `dur` por palabra */
function hablar(partes, { t0 = 0, dur = .35, pausa = 1 } = {}) {
  const ws = []; let t = t0;
  for (const p of partes) { for (const x of p.split(/\s+/).filter(Boolean)) { ws.push({ texto: x, desde: +t.toFixed(3), hasta: +(t + dur).toFixed(3) }); t += dur; } t += pausa; }
  return ws;
}
const comoTranscripcion = (ws, voz = null) => ({ idioma: 'es', duracion: ws.length ? ws[ws.length - 1].hasta + 1 : 1, desde: 0, ...(voz ? { voz } : {}),
  frases: ws.length ? [{ desde: ws[0].desde, hasta: ws[ws.length - 1].hasta, texto: ws.map(w => w.texto).join(' '), palabras: ws }] : [] });

test.describe('P.2 · alucinaciones de Whisper', () => {
  test('habla normal: no marca nada', () => {
    const ws = hablar(['Bueno ya estoy en la cima de la Maliciosa', 'hace un viento que te mueres pero merece la pena', 'ahora bajamos por el otro lado hasta el coche']);
    expect(AL.detectar(ws)).toEqual([]);
    const r = AL.anotar(comoTranscripcion(ws));
    expect(r.dudosos).toEqual([]); expect(r.frases.some(f => f.dudoso)).toBe(false);
  });
  test('la misma frase en bucle: se deja la primera vez y se marcan las demás', () => {
    const f = 'y en función de eso te diré si puedo empezar a subir cuestas';
    const ws = hablar(['Hoy empezamos la ruta', f, f, f, f, 'y listo'], { pausa: 0 });
    const r = AL.anotar(comoTranscripcion(ws));
    expect(r.dudosos.length).toBe(1);
    expect(r.dudosos[0].motivo).toBe('bucle');
    expect(r.dudosos[0].palabras).toBeGreaterThanOrEqual(13 * 3);
    const buenas = r.frases.filter(x => !x.dudoso).map(x => x.texto).join(' ');
    expect(buenas).toContain('Hoy empezamos la ruta y en función de eso te diré si puedo empezar a subir cuestas');
    expect(buenas).toContain('listo');
    expect(r.frases.filter(x => x.dudoso).length).toBeGreaterThan(0);
  });
  test('una muletilla repetida dos veces no es un bucle', () => {
    expect(AL.detectar(hablar(['así que así que vamos a ver', 'vale vale vale vamos allá']))).toEqual([]);
  });
  test('sin voz: racha de 3 palabras o más lejos de todo tramo de voz', () => {
    const voz = [[0, 3]];
    const ws = hablar(['hola qué tal'], { dur: .5 }).concat(hablar(['esto lo ha inventado Whisper'], { t0: 20, dur: .3 }));
    const h = AL.detectar(ws, { voz });
    expect(h.length).toBe(1); expect(h[0].motivo).toBe('sin voz'); expect(h[0].i0).toBe(3);
  });
  test('tiempos imposibles: ocho palabras o más en medio segundo', () => {
    const ws = hablar(['empiezo a hablar tranquilamente ahora'], { dur: .4 });
    const ap = 'esto es un montón de palabras todas muy juntas'.split(' ').map((x, k) => ({ texto: x, desde: 10 + k * .02, hasta: 10.03 + k * .02 }));
    const h = AL.detectar([...ws, ...ap], { voz: [[0, 3], [9.9, 10.4]] });
    expect(h.some(x => x.motivo === 'tiempos imposibles')).toBe(true);
  });
  test('créditos inventados (Subtítulos realizados por la comunidad de Amara.org)', () => {
    const h = AL.detectar(hablar(['vamos con la ruta', 'Subtítulos realizados por la comunidad de Amara.org']));
    expect(h.some(x => x.motivo === 'frase de relleno')).toBe(true);
  });
  test('anotar es idempotente y las palabras dudosas quedan fuera de palabrasDe', () => {
    const f = 'uno dos tres cuatro cinco seis siete ocho';
    const ws = hablar([f, f, f, 'fin'], { pausa: 0 });
    const r = AL.anotar(comoTranscripcion(ws)), n1 = r.frases.length;
    AL.anotar(r); expect(r.frases.length).toBe(n1);
    const pal = TR.palabrasDe([{ desde: 0, hasta: r.duracion, r }]);
    expect(pal.length).toBe(ws.length - 16);
  });
  test('cargar() marca lo dudoso al leer una transcripción ya guardada, y { dudosos: true } la deja tal cual', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp2-'));
    try {
      const ws = hablar(['a b c d e f g h', 'a b c d e f g h', 'a b c d e f g h'], { pausa: 0 }), f = path.join(dir, 'x-0123456789.json');
      fs.writeFileSync(f, JSON.stringify({ archivo: 'x.mp4', version: 3, ...comoTranscripcion(ws) }));
      const c = TR.cargar({ json: f }); expect(c.r.dudosos.length).toBe(1);
      expect(TR.cargar({ json: f }, { dudosos: true }).r.dudosos).toBeUndefined();
      expect(TR.resumen({ clave: '0123456789', json: f, desde: 0, duracion: 9, hasta: 9 }, c.r).dudosos).toBe(1);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  test('el conector (findTranscript) no da las frases dudosas a los shorts', () => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp2c-'));
    try {
      fs.mkdirSync(path.join(raiz, 'app', 'medios', 'transcripciones'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'app', 'index.html'), '');
      process.env.BEAGU_STUDIO_DIR = raiz;
      const video = path.join(raiz, 'v.mp4'); fs.writeFileSync(video, 'x');
      const id = TR.identidad(video), f = 'uno dos tres cuatro cinco seis siete ocho';
      const ws = hablar(['inicio de la grabación', f, f, f], { pausa: 0 });
      const k = TR.clave(id, { version: 3, modelo: 'large-v3' }), dir = path.join(raiz, 'app', 'medios', 'transcripciones');
      TR.guardar(dir, id, k, { ...comoTranscripcion(ws), modelo: 'large-v3' }, { version: 3 });
      const tx = C().findTranscript(video, null, [[0, 40]]);
      expect(tx).toBeTruthy();
      const palabras = tx.frases.flatMap(x => x.palabras || []).length;
      expect(palabras).toBe(ws.length - 16);
    } finally { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(raiz, { recursive: true, force: true }); }
  });
});

const quitado = r => r.tramos.filter(t => t.accion === 'quitar').map(t => t.texto).join(' | ');
const quedado = r => r.tramos.filter(t => t.accion === 'quedarse').map(t => t.texto).join(' | ');

test.describe('P.3 · tomas falsas y muletillas', () => {
  test('una frase bien dicha no se toca', () => {
    const r = TOM.detectarTomas(hablar(['Hoy subimos a la Maliciosa por el camino de siempre.', 'Hace mucho viento arriba pero merece la pena.'], { pausa: 1.5 }));
    expect(r.tomas).toBe(0); expect(r.tramos.length).toBe(1); expect(r.tramos[0].accion).toBe('quedarse');
  });
  test('arranque repetido: se queda la última toma y lo anterior se quita', () => {
    const r = TOM.detectarTomas(hablar(['parte 2 de la excu...', 'parte 2 de la excursión', 'parte 2 de la excursión de la montaña.'], { pausa: 1.5 }));
    expect(r.tomas).toBe(1);
    expect(quedado(r)).toBe('parte 2 de la excursión de la montaña.');
    expect(r.tramos[0].motivo).toMatch(/arranque repetido/);
  });
  test('«¿qué digo?»: se quita lo que corrige hasta la muletilla', () => {
    const r = TOM.detectarTomas(hablar(['La caminata empezó tarde', 'el guía nos dio cita, que digo, el guía veterano nos dio cita pronto.'], { pausa: 1.5 }));
    expect(quitado(r)).toContain('que digo');
    expect(quedado(r)).toContain('veterano nos dio cita pronto');
    expect(quedado(r)).not.toContain('que digo');
  });
  test('una palabra corregida en la misma frase («de habilidad, digo, de movilidad»)', () => {
    const r = TOM.detectarTomas(hablar(['Los ejercicios de habilidad, digo, de movilidad.']));
    expect(quitado(r)).toBe('de habilidad, digo,');
    expect(quedado(r)).toContain('Los ejercicios'); expect(quedado(r)).toContain('de movilidad.');
  });
  test('«no, perdón» y «espera» sin nada que corregir se quitan solos', () => {
    const r = TOM.detectarTomas(hablar(['Hoy empezamos la ruta de la cima.', 'No, perdón.', 'Hoy empezamos la ruta de la cima desde Cercedilla.'], { pausa: 1.5 }));
    expect(quitado(r)).toContain('perdón');
    expect(quedado(r)).toContain('desde Cercedilla');
    const e = TOM.detectarTomas(hablar(['Vamos a empezar con el vídeo de hoy.', 'Espera.', 'Y ahora sí, empezamos con el vídeo de hoy.'], { pausa: 1.5 }));
    expect(quitado(e)).toContain('Espera');
  });
  test('frase cortada (acaba en puntos suspensivos) y muletilla suelta («joder»)', () => {
    const r = TOM.detectarTomas(hablar(['Esto es la fase de rea...', 'Esto es la fase de rehidratación y movilidad.', 'Joder.'], { pausa: 1.5 }));
    expect(quitado(r)).toContain('rea...'); expect(quitado(r)).toContain('Joder');
    expect(quedado(r)).toBe('Esto es la fase de rehidratación y movilidad.');
  });
  test('los tramos cubren lo hablado sin huecos ni solapes y los cortes caen entre palabras', () => {
    const ws = hablar(['parte 2 de la excu...', 'parte 2 de la excursión de la montaña.'], { pausa: 1.5 }), r = TOM.detectarTomas(ws);
    for (let i = 1; i < r.tramos.length; i++) expect(r.tramos[i].desde).toBeCloseTo(r.tramos[i - 1].hasta, 3);
    expect(r.tramos[0].desde).toBeGreaterThanOrEqual(0);
    const corte = r.tramos[0].hasta, ultimaQuitada = ws[4].hasta, primeraQueda = ws[5].desde;
    expect(corte).toBeGreaterThanOrEqual(ultimaQuitada); expect(corte).toBeLessThanOrEqual(primeraQueda);
  });
  test('detectarEnTranscripcion ignora lo dudoso (P.2) y trozosQueSeQuedan resta los tramos a quitar', () => {
    const ws = hablar(['a b c d e f g h', 'a b c d e f g h', 'a b c d e f g h', 'Seguimos con la ruta hacia el pico.'], { pausa: 0 });
    const r = AL.anotar(comoTranscripcion(ws)), t = TOM.detectarEnTranscripcion(r);
    expect(t.tramos.map(x => x.texto).join(' ')).not.toContain('a b c d e f g h a b c d e f g h');
    const tr = [{ desde: 2, hasta: 5, accion: 'quitar' }, { desde: 8, hasta: 9, accion: 'quitar' }];
    expect(TOM.trozosQueSeQuedan(tr, 0, 10)).toEqual([[0, 2], [5, 8], [9, 10]]);
    expect(TOM.trozosQueSeQuedan(tr, 3, 4)).toEqual([]);
  });
});

test.describe('P.3 · conector: limpiar_tomas y tomas:"limpias"', () => {
  let raiz, video;
  test.beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp3-'));
    fs.mkdirSync(path.join(raiz, 'app', 'medios', 'transcripciones'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'app', 'index.html'), '');
    process.env.BEAGU_STUDIO_DIR = raiz;
    video = path.join(raiz, 'bruto.mp4'); fs.writeFileSync(video, 'x');
    const id = TR.identidad(video), ws = hablar(['parte 2 de la excu...', 'parte 2 de la excursión de la montaña.', 'Y eso es todo por hoy.'], { pausa: 1.5 });
    TR.guardar(path.join(raiz, 'app', 'medios', 'transcripciones'), id, TR.clave(id, { version: 3, modelo: 'large-v3' }), { ...comoTranscripcion(ws), modelo: 'large-v3' }, { version: 3 });
  });
  test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(raiz, { recursive: true, force: true }); });

  test('limpiar_tomas lista QUITAR y quedarse con su motivo; sin transcripción lo dice', () => {
    const c = C(), txt = c.callTool('limpiar_tomas', { ruta: video });
    expect(txt).toContain('1 toma falsa'); expect(txt).toMatch(/QUITAR\s+\[[\d,]+–[\d,]+\] \(arranque repetido/); expect(txt).toContain('quedarse');
    expect(txt).toContain('excursión de la montaña');
    const otro = path.join(raiz, 'otro.mp4'); fs.writeFileSync(otro, 'y');
    expect(() => c.callTool('limpiar_tomas', { ruta: otro })).toThrow(/No hay transcripción guardada/);
    expect(() => c.callTool('limpiar_tomas', {})).toThrow(/Falta/);
  });
  test('tomas:"limpias" parte el tramo y deja fuera la toma falsa; sin pedirlo no cambia nada', async () => {
    const c = C(), avisos = [], vid = { file: video };
    const tr = { i: 0, desde: 0, hasta: 14, len: 14, off: 0, sil: null };
    const sin = await c.quitarTomas([tr], vid, { tramos: [{}] }, avisos);
    expect(sin.length).toBe(1);
    const con = await c.quitarTomas([{ ...tr }], vid, { tomas: 'limpias', tramos: [{}] }, avisos);
    expect(con.length).toBeGreaterThanOrEqual(1);
    const total = con.reduce((s, t) => s + t.len, 0);
    expect(total).toBeLessThan(14); expect(con[0].desde).toBeGreaterThan(3); // empieza en la toma buena
    expect(con.every((t, k) => t.i === k)).toBe(true);
    expect(avisos.join(' ')).toContain('tomas falsas quitados');
    const porTramo = await c.quitarTomas([{ ...tr }, { ...tr, i: 1, desde: 0, hasta: 14 }], vid, { tramos: [{ tomas: 'limpias' }, {}] }, []);
    expect(porTramo.length).toBe(con.length + 1);
  });
});

test.describe('servidor.mjs: /api/transcripciones/leer marca lo dudoso y trae las tomas falsas', () => {
  const http = require('node:http');
  const { spawn } = require('node:child_process');
  const PORT = 47671;
  let dir, proc, salida = '';
  const pedir = ruta => new Promise((resolve, reject) => {
    const rq = http.request({ host: '127.0.0.1', port: PORT, path: ruta, method: 'GET', headers: { Host: `localhost:${PORT}`, Origin: `http://localhost:${PORT}` } }, res => {
      const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts).toString('utf8') }));
    });
    rq.on('error', reject); rq.end();
  });
  test.beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp-srv-'));
    const raiz = path.join(dir, 'app');
    for (const d of ['dist', 'inbox', 'biblioteca', path.join('medios', 'transcripciones')]) fs.mkdirSync(path.join(raiz, d), { recursive: true });
    fs.writeFileSync(path.join(raiz, 'dist', 'index.html'), 'HOLA');
    const f = 'uno dos tres cuatro cinco seis siete ocho', ini = hablar(['parte 2 de la excu...', 'parte 2 de la excursión de la montaña.'], { pausa: 1.5 }), ws = [...ini, ...hablar([f, f, f], { t0: ini[ini.length - 1].hasta + 1.5, pausa: 0 })];
    fs.writeFileSync(path.join(raiz, 'medios', 'transcripciones', 'toma-0123456789.json'), JSON.stringify({ archivo: path.join(raiz, 'medios', 'toma.mp4'), clave: '0123456789', version: 3, modelo: 'large-v3', ...comoTranscripcion(ws) }));
    proc = spawn(process.execPath, [path.join(__dirname, '..', 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: raiz, BEAGU_PUERTO: String(PORT), BEAGU_SIN_NAVEGADOR: '1' } });
    proc.stdout.on('data', d => { salida += d; }); proc.stderr.on('data', d => { salida += d; });
    for (let i = 0; i < 100; i++) { try { if ((await pedir('/api/estado')).status === 200) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error('El servidor no arranca:\n' + salida);
  });
  test.afterAll(() => { try { proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(dir, { recursive: true, force: true }); });

  test('leer da la transcripción con las frases dudosas marcadas y las tomas detectadas; fuera de la carpeta, no', async () => {
    const r = await pedir('/api/transcripciones/leer?archivo=' + encodeURIComponent('medios/transcripciones/toma-0123456789.json'));
    expect(r.status).toBe(200);
    const j = JSON.parse(r.body);
    expect(j.dudosos.length).toBe(1); expect(j.frases.some(f => f.dudoso === 'bucle')).toBe(true);
    expect(j.tomas.tomas).toBeGreaterThanOrEqual(1); expect(j.tomas.tramos.some(t => t.accion === 'quitar' && /arranque repetido/.test(t.motivo))).toBe(true);
    expect((await pedir('/api/transcripciones/leer?archivo=' + encodeURIComponent('../package.json'))).status).toBe(404);
    expect((await pedir('/api/transcripciones/leer?archivo=' + encodeURIComponent('medios/transcripciones/no-0123456789.json'))).status).toBe(404);
  });
});

test.describe('app · Medios: tomas falsas detectadas y «Transcribir todos»', () => {
  const CLAVE = 'abcdef0123', ARCHIVO = `medios/transcripciones/toma-${CLAVE}.json`;
  const FRASES = [{ desde: 0.2, hasta: 0.9, texto: 'Hola a todos', palabras: [{ texto: 'Hola', desde: 0.2, hasta: 0.4 }, { texto: 'a', desde: 0.4, hasta: 0.5 }, { texto: 'todos', desde: 0.5, hasta: 0.9 }] }];
  const RECURSO = { clave: CLAVE, archivo: ARCHIVO, desde: 0, dur: 2, hasta: 2, idioma: 'es', modelo: 'large-v3', frases: 1, palabras: 3 };
  const TOMAS = { tomas: 1, quitar: 3, quedan: 5, tramos: [{ desde: 0, hasta: 3, accion: 'quitar', motivo: 'arranque repetido (se queda el último)', texto: 'parte 2 de la excu...', palabras: 5 }, { desde: 3, hasta: 8, accion: 'quedarse', texto: 'parte 2 de la excursión', palabras: 5 }] };
  async function preparar(page) {
    const sim = await simularServidor(page, { estado: { ...ESTADO, whisper: { listo: true, modelo: 'large-v3', gpu: 'cpu' } } });
    Object.assign(sim, { pedidos: [] });
    await page.route(/\/api\/transcribir$/, r => { sim.pedidos.push(JSON.parse(r.request().postData())); return json(r, { trabajo: 'cccccccccccc' }, 202); });
    await page.route(/\/api\/trabajos\/cccccccccccc$/, r => json(r, { id: 'c', estado: 'listo', progreso: 1, resultado: { idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', segundosDeProceso: 1, duracion: 2, desde: 0, frases: FRASES, segmentos: FRASES, cache: false, recurso: RECURSO } }));
    await page.route(/\/api\/transcripciones\/leer\?/, r => json(r, { archivo: 'x', frases: FRASES, voz: [], tomas: TOMAS }));
    await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
    const b64 = await hacerMp4(page); await nuevaAnimacion(page);
    await page.evaluate(async b64 => {
      const ed = window.__CS.MODS.motion, bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      ed.T.t = 1; await ed.addFile(new File([u], 'toma.mp4', { type: 'video/mp4' }), null);
    }, b64);
    await page.getByRole('tab', { name: 'Medios' }).click();
    return sim;
  }
  test('«Transcribir todos» transcribe los medios sin transcripción y el aviso enseña las tomas falsas con su lista', async ({ page }) => {
    const sim = await preparar(page);
    await expect(page.getByRole('button', { name: /Transcribir todos/ })).toBeVisible();
    await page.getByRole('button', { name: /Transcribir todos/ }).click();
    await expect(page.locator('.mediapool .mtr')).toHaveCount(1, { timeout: 15000 });
    expect(sim.pedidos).toHaveLength(1); expect(sim.pedidos[0].archivo).toMatch(/^medios\//);
    const aviso = page.locator('.mediapool .mtomas');
    await expect(aviso).toContainText('1 toma falsa detectada', { timeout: 15000 });
    await aviso.locator('summary').click();
    await expect(aviso).toContainText('arranque repetido'); await expect(aviso).toContainText('parte 2 de la excu...');
    await expect(aviso).not.toContainText('parte 2 de la excursión'); // lo que se queda no se lista
    // con todos transcritos, no vuelve a pedir nada
    await page.getByRole('button', { name: /Transcribir todos/ }).click();
    await page.waitForTimeout(300); expect(sim.pedidos).toHaveLength(1);
  });
});

test.describe('P.1 · transcribir una carpeta entera', () => {
  const CAR = require('../servidor/carpeta.cjs');
  const { spawnSync } = require('node:child_process');
  let ffmpeg = null; try { ffmpeg = require('../servidor/ffmpeg.cjs').findFfmpeg().ffmpeg; } catch (e) { /* sin ffmpeg: las pruebas con vídeo se saltan */ }

  test('listarMedios: vídeos y audios por orden de nombre, sin subcarpetas ni otros archivos', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp1-'));
    try {
      for (const n of ['VID_20261103_144605_201.mp4', 'VID_20261103_142808_195.mp4', 'nota.txt', 'audio.m4a', '.oculto.mp4']) fs.writeFileSync(path.join(d, n), 'x');
      fs.mkdirSync(path.join(d, 'sub')); fs.writeFileSync(path.join(d, 'sub', 'dentro.mp4'), 'x');
      expect(CAR.listarMedios(d).map(f => path.basename(f))).toEqual(['audio.m4a', 'VID_20261103_142808_195.mp4', 'VID_20261103_144605_201.mp4']);
      expect(() => CAR.listarMedios(path.join(d, 'no'))).toThrow(/No existe la carpeta/);
      expect(() => CAR.listarMedios(path.join(d, 'nota.txt'))).toThrow(/no es una carpeta/);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
  test('horaDeNombre lee la hora del móvil y mmss formatea', () => {
    expect(CAR.horaDeNombre('D:\\x\\VID_20261103_144605_201.mp4')).toEqual({ fecha: '2026-11-03', hora: '14:46:05' });
    expect(CAR.horaDeNombre('final.mp4')).toBeNull(); expect(CAR.horaDeNombre('VID_20261399_256161_1.mp4')).toBeNull();
    expect(CAR.mmss(83.4)).toBe('1:23'); expect(CAR.mmss(3723)).toBe('1:02:03');
  });
  test('guionDelDia: un bloque por clip con [m:ss] por frase, ✂ en las tomas falsas, dudosos y errores', () => {
    const tomas = TOM.detectarTomas(hablar(['parte 2 de la excu...', 'parte 2 de la excursión de la montaña.'], { pausa: 1.5 }));
    const md = CAR.guionDelDia([
      { nombre: 'VID_20261103_142808_195.mp4', dur: 80, frases: [{ desde: 0, hasta: 2, texto: 'parte 2 de la excu...' }, { desde: 4, hasta: 7, texto: 'parte 2 de la excursión de la montaña.' }], tomas, dudosos: [{ desde: 62, hasta: 70, motivo: 'bucle' }] },
      { nombre: 'roto.mp4', dur: 0, error: 'no se puede leer' },
      { nombre: 'mudo.mp4', dur: 5, frases: [] },
    ], { titulo: 'Guion del día · Preparacion-P2', modelo: 'large-v3', fecha: '2026-11-03' });
    expect(md).toContain('# Guion del día · Preparacion-P2');
    expect(md).toContain('## 1. VID_20261103_142808_195.mp4 (1:20) · 14:28:08');
    expect(md).toContain('[0:00] ✂ parte 2 de la excu...'); expect(md).toContain('[0:04] parte 2 de la excursión de la montaña.');
    expect(md).toContain('1 toma falsa'); expect(md).toContain('1:02–1:10 bucle');
    expect(md).toContain('_No se ha podido transcribir: no se puede leer_'); expect(md).toContain('_(sin voz)_');
    expect(md).not.toContain('\r');
  });
  test('transcribir_carpeta: usa lo ya guardado, escribe el guion del día en app/exportados y deja los brutos intactos', async () => {
    test.skip(!ffmpeg, 'hace falta ffmpeg para crear un vídeo de prueba');
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp1c-')), brutos = path.join(raiz, 'brutos');
    try {
      fs.mkdirSync(path.join(raiz, 'app', 'medios', 'transcripciones'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'app', 'index.html'), ''); fs.mkdirSync(brutos);
      process.env.BEAGU_STUDIO_DIR = raiz;
      const v = path.join(brutos, 'VID_20261103_142808_195.mp4');
      expect(spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=12', '-f', 'lavfi', '-i', 'sine=d=12', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', v]).status).toBe(0);
      const id = TR.identidad(v), ws = hablar(['parte 2 de la excu...', 'parte 2 de la excursión de la montaña.'], { pausa: 1.5 });
      const dirT = path.join(raiz, 'app', 'medios', 'transcripciones');
      TR.guardar(dirT, id, TR.clave(id, { version: 3, modelo: 'large-v3' }), { ...comoTranscripcion(ws), duracion: 12, modelo: 'large-v3' }, { version: 3 });
      const txt = await C().callTool('transcribir_carpeta', { carpeta: brutos });
      expect(txt).toContain('1 clips'); expect(txt).toContain('1 ya estaban guardados'); expect(txt).toContain('1 toma falsa detectada');
      const md = path.join(raiz, 'app', 'exportados', 'guion-del-dia', 'brutos.md');
      expect(txt).toContain(md); expect(fs.existsSync(md)).toBe(true);
      expect(fs.readFileSync(md, 'utf8')).toContain('✂ parte 2 de la excu...');
      expect(fs.readdirSync(brutos)).toEqual(['VID_20261103_142808_195.mp4']);
    } finally { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(raiz, { recursive: true, force: true }); }
  });
  test('transcribir_carpeta: sin carpeta, carpeta que no existe o vacía; y no escribe dentro de los brutos', async () => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp1d-')), brutos = path.join(raiz, 'brutos');
    try {
      fs.mkdirSync(path.join(raiz, 'app'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'app', 'index.html'), ''); fs.mkdirSync(brutos);
      process.env.BEAGU_STUDIO_DIR = raiz; const c = C();
      await expect(c.callTool('transcribir_carpeta', {})).rejects.toThrow(/Falta «carpeta»/);
      await expect(c.callTool('transcribir_carpeta', { carpeta: path.join(raiz, 'no') })).rejects.toThrow(/No existe la carpeta/);
      await expect(c.callTool('transcribir_carpeta', { carpeta: brutos })).rejects.toThrow(/No hay vídeos ni audios/);
      fs.writeFileSync(path.join(brutos, 'a.mp4'), 'x');
      await expect(c.callTool('transcribir_carpeta', { carpeta: brutos, salida: path.join(brutos, 'guion.md') })).rejects.toThrow(/no se escribe dentro de la carpeta de los brutos/);
    } finally { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(raiz, { recursive: true, force: true }); }
  });
});

test.describe('O.10 · pre-montaje para DaVinci (.fcpxml 1.9)', () => {
  const PM = require('../servidor/premontaje.cjs');
  const { spawnSync } = require('node:child_process');
  let ffmpeg = null; try { ffmpeg = require('../servidor/ffmpeg.cjs').findFfmpeg().ffmpeg; } catch (e) { /* sin ffmpeg: se saltan las pruebas con vídeo */ }
  const CAD = PM.cadencia(30000 / 1001);
  const info = (nombre, extra = {}) => ({ file: 'D:\\Videos\\Brutos\\' + nombre, nombre, dur: 60.06, ...CAD, w: 2688, h: 1520, tc: 0, audio: { canales: 2, rate: 48000 }, frames: Math.round(60.06 * CAD.fps), ...extra });
  const num = s => { const m = /^(\d+)\/(\d+)s$/.exec(s); return m ? +m[1] / +m[2] : s === '0s' ? 0 : NaN; };

  test('cadencia y timecode: 29,97 fps -> 1001/30000 s; «01:00:03:18» -> segundos', () => {
    expect(CAD).toMatchObject({ num: 30000, den: 1001 }); expect(PM.cadencia(25)).toMatchObject({ num: 25, den: 1 }); expect(PM.cadencia(59.94)).toMatchObject({ num: 60000, den: 1001 });
    expect(PM.tcASegundos('01:00:03:18', 30)).toBeCloseTo(3603.6, 3); expect(PM.tcASegundos('00:00:10;15', 29.97)).toBeCloseTo(10.5, 2); expect(PM.tcASegundos('no', 30)).toBeNull();
    expect(PM.tiempo(30, CAD)).toBe('30030/30000s'); expect(PM.tiempo(0, CAD)).toBe('0s');
    expect(PM.urlDe('D:\\Vídeos\\mi clip.mp4')).toBe('file:///D:/V%C3%ADdeos/mi%20clip.mp4');
  });
  test('trozosDeClip: quita la toma falsa y los silencios largos, con margen, y cuenta lo quitado', () => {
    const a = hablar(['parte 2 de la excu...'], { t0: 1, pausa: 0 }), b = hablar(['parte 2 de la excursión de la montaña.'], { t0: 8 }), c = hablar(['Y esto sigue sin pausas largas hasta aquí.'], { t0: 8 + 4 + 5, pausa: 0 });
    const ws = [...a, ...b, ...c], r = PM.trozosDeClip(ws, { duracion: 30 });
    expect(r.tomas.n).toBe(1);
    expect(r.trozos.length).toBe(2); // la toma buena y lo de después de 5 s de silencio
    expect(r.trozos[0][0]).toBeCloseTo(8 - .15, 2); expect(r.trozos[1][0]).toBeCloseTo(17 - .15, 2);
    expect(r.queda).toBeLessThan(15); expect(r.silencio).toBeGreaterThan(5);
    const sin = PM.trozosDeClip(ws, { duracion: 30, tomas: false, silencios: false });
    expect(sin.trozos).toEqual([[0, 30]]);
    const soloTomas = PM.trozosDeClip(ws, { duracion: 30, silencios: false });
    expect(soloTomas.trozos.every(([x, y]) => y <= a[0].desde || x >= a[a.length - 1].hasta - .01)).toBe(true); // ningún trozo pisa la toma falsa del principio
  });
  test('temasDe: marca el cambio de tema (vocabulario distinto) y no inventa en un tema único', () => {
    const f1 = 'la mochila necesita correas de ajuste y cremalleras para repartir la carga después de la compra del material';
    const f2 = 'la ruta hacia la cima sube por el sendero entre pinos con mucho viento y nieve en la montaña';
    const dos = hablar([...Array(8).fill(f1), ...Array(8).fill(f2)], { pausa: .5 });
    const t = PM.temasDe(dos);
    expect(t.length).toBe(1); expect(t[0].texto).toMatch(/^Tema: /); expect(t[0].texto).toMatch(/ruta|cima|sendero|viento|montaña/);
    expect(t[0].t).toBeGreaterThan(40); expect(t[0].t).toBeLessThan(70);
    expect(PM.temasDe(hablar(Array(16).fill(f1), { pausa: .5 }))).toEqual([]);
    expect(PM.temasDe(hablar(['corto'], {}))).toEqual([]);
  });
  test('fcpxml: bien formado, con el formato de los .fcpxml de DaVinci y tiempos en fotogramas que suman la secuencia', async ({ page }) => {
    const clips = [
      { info: info('VID_A.mp4', { tc: 3600 }), trozos: [[1, 5], [10.5, 12]], marcadores: [{ t: 11, texto: 'Tema: fuerza & "piernas"' }], etiqueta: 'VID_A · 14:28:08' },
      { info: info('VID_B.mp4', { w: 1920, h: 1080 }), trozos: [[0, 3.5]] },
      { info: info('VID_C.mp4', { audio: null }), trozos: [] },
    ];
    const r = PM.fcpxml(clips, { titulo: 'Prueba <1>', evento: 'Pre-montaje' });
    expect(r.tramos).toBe(3); expect(r.marcadores).toBe(3); // el de tema y uno por clip
    expect(r.xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">')).toBe(true);
    expect(r.xml).not.toContain('\r');
    // formato del ejemplo real: asset con start, duration, format, audio* y media-rep original-media con file:///
    expect(r.xml).toMatch(/<asset id="r\d" name="VID_A\.mp4" start="108108000\/30000s" duration="\d+\/30000s" hasVideo="1" hasAudio="1" format="r0" audioSources="1" audioChannels="2" audioRate="48000">/);
    expect(r.xml).toContain('<media-rep kind="original-media" src="file:///D:/Videos/Brutos/VID_A.mp4"/>');
    expect(r.xml).toContain('<sequence format="r0" duration='); expect(r.xml).toContain('tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k"');
    expect(r.xml).toContain('<adjust-conform type="fit"/>'); // el clip de otra resolución
    expect(r.xml).toContain('value="Tema: fuerza &amp; &quot;piernas&quot;"'); expect(r.xml).toContain('<project name="Prueba &lt;1&gt;">');
    // el XML se lee entero en el navegador (sin parsererror) y los números cuadran
    await page.setContent('<html></html>');
    const v = await page.evaluate(xml => {
      const d = new DOMParser().parseFromString(xml, 'application/xml');
      if (d.querySelector('parsererror')) return { error: d.querySelector('parsererror').textContent.slice(0, 200) };
      return { clips: [...d.querySelectorAll('asset-clip')].map(c => ({ offset: c.getAttribute('offset'), start: c.getAttribute('start'), duration: c.getAttribute('duration'), ref: c.getAttribute('ref') })),
        seq: d.querySelector('sequence').getAttribute('duration'), marcadores: d.querySelectorAll('marker').length, assets: d.querySelectorAll('asset').length, formatos: d.querySelectorAll('format').length };
    }, r.xml);
    expect(v.error).toBeUndefined(); expect(v.assets).toBe(2); expect(v.formatos).toBe(2); expect(v.marcadores).toBe(3);
    let off = 0; for (const c of v.clips) { expect(num(c.offset)).toBeCloseTo(off, 6); off += num(c.duration); }
    expect(num(v.seq)).toBeCloseTo(off, 6); expect(r.duracion).toBeCloseTo(off, 2);
    expect(num(v.clips[0].start)).toBeCloseTo(3603.6 + 1, 2); // 01:00:00:00 a 29,97 son 108000 fotogramas (3603,6 s de verdad) + el segundo 1 del archivo
    expect(num(v.clips[0].duration)).toBeCloseTo(4, 1); // 4 s redondeados a fotogramas
    for (const c of v.clips) expect(Math.abs(num(c.duration) * CAD.fps - Math.round(num(c.duration) * CAD.fps))).toBeLessThan(1e-6); // fotogramas enteros
    expect(() => PM.fcpxml([{ info: info('x.mp4'), trozos: [] }])).toThrow(/No queda ningún tramo/);
  });
});

test.describe('conector 3.13.0', () => {
  let raiz;
  test.beforeEach(() => { raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fpv-')); fs.mkdirSync(path.join(raiz, 'app'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'app', 'index.html'), ''); process.env.BEAGU_STUDIO_DIR = raiz; });
  test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(raiz, { recursive: true, force: true }); });

  test('versión, herramientas nuevas en TOOLS y manifest, y guía corta de menos de 400 palabras', () => {
    const c = C(), manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
    expect(manifest.version).toBe('3.25.0'); expect(fs.readFileSync(path.join(__dirname, '..', 'conector', 'server', 'index.js'), 'utf8')).toContain("const VERSION = '3.25.0'");
    const nuevas = { limpiar_tomas: ['ruta', 'previsualizar', 'desde', 'hasta'], transcribir_carpeta: ['carpeta', 'modelo', 'idioma', 'gpx', 'huso', 'salida', 'cancelar'] };
    for (const [n, props] of Object.entries(nuevas)) {
      const t = c.TOOLS.find(x => x.name === n); expect(t, n).toBeTruthy();
      expect(Object.keys(t.inputSchema.properties)).toEqual(props); expect(manifest.tools.map(x => x.name)).toContain(n);
      expect(t.description.length).toBeGreaterThan(100);
    }
    expect(c.TOOLS.find(x => x.name === 'limpiar_tomas').inputSchema.required).toEqual(['ruta']);
    expect(c.TOOLS.find(x => x.name === 'transcribir_carpeta').inputSchema.required).toEqual(['carpeta']);
    expect(new Set(c.TOOLS.map(t => t.name)).size).toBe(c.TOOLS.length); // ni repetidas
    expect(c.TOOLS.length).toBe(manifest.tools.length);
    const resumen = c.callTool('guia_beagu_studio', {});
    expect(resumen.split(/\s+/).length).toBeLessThan(400); expect(resumen).not.toContain('premontar');
    const tr = c.callTool('guia_beagu_studio', { seccion: 'transcripcion' });
    for (const s of ['limpiar_tomas', 'transcribir_carpeta', 'dudoso']) expect(tr).toContain(s);
    expect(c.callTool('guia_beagu_studio', { seccion: 'shorts' })).toContain('"tomas":"limpias"');
    for (const n of ['montar_short', 'ver_short']) expect(c.TOOLS.find(t => t.name === n).inputSchema.properties.guion.description).toContain('tomas?: "limpias"');
  });
});
