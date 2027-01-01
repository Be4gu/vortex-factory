// Fase I.3 (conector 3.7.0): la caché de transcripciones es la misma que la de la app, findTranscript solo acepta la del archivo exacto
// que cubre los tramos (y avisa si no trae el tiempo de cada palabra), y subtitular_pista deja la orden para la app.
// Whisper simulado (tests/fixtures/motor-falso.cjs); los vídeos de prueba los genera ffmpeg en una carpeta temporal.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
// el conector guarda en memoria el Whisper que cargó la primera vez (real o de mentira): se descarta al empezar y al acabar
const olvidarConector = () => { try { delete require.cache[require.resolve(SERVER)]; } catch (e) { /* no estaba cargado */ } };
test.beforeAll(olvidarConector); test.afterAll(olvidarConector);
const TR = require('../servidor/transcripciones.cjs');
const { aSrt, VERSION: VERSION_WHISPER, vocabulario } = require('../servidor/whisper.cjs');
const VOCAB = vocabulario ? vocabulario().hash : ''; // si Ana tiene vocabulario propio, entra en la clave
let dir, videos;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fi3-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  videos = path.join(dir, 'videos'); fs.mkdirSync(videos);
  process.env.BEAGU_STUDIO_DIR = dir; process.env.BEAGU_MOTOR_FALSO = path.join(__dirname, 'fixtures', 'motor-falso.cjs');
});
test.afterEach(() => { for (const k of ['BEAGU_STUDIO_DIR', 'BEAGU_MOTOR_FALSO', 'FALSO_SIN_WHISPER']) delete process.env[k]; fs.rmSync(dir, { recursive: true, force: true }); });
const medio = (nombre, txt = 'x') => { const f = path.join(videos, nombre); fs.writeFileSync(f, txt); return f; };
const cache = () => TR.dirDe(path.join(dir, 'app'));
const P = (texto, desde, hasta) => ({ texto, desde, hasta });
/* una transcripción "hecha por la app" (servidor.mjs): con el mismo código de servidor/transcripciones.cjs */
function guardaComoLaApp(file, desde, hasta, palabras = true) {
  const id = TR.identidad(file), ws = [P('Hola', desde + .5, desde + .9), P('a', desde + .9, desde + 1), P('todos', desde + 1, desde + 1.5)];
  const fr = [{ desde: desde + .5, hasta: desde + 1.5, texto: 'Hola a todos', ...(palabras ? { palabras: ws } : {}) }];
  const r = { idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', segundosDeProceso: 1, duracion: hasta - desde, desde, segmentos: fr, frases: fr };
  const k = TR.clave(id, { desde, hasta, idioma: 'es', modelo: 'large-v3', version: VERSION_WHISPER });
  return TR.guardar(cache(), id, k, r, { version: VERSION_WHISPER, aSrt }).json;
}

test('conector 3.8.0: subtitular_pista está en las herramientas, el manifest y la guía', () => {
  const c = C(), manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
  expect(c.TOOLS.map(t => t.name)).toContain('subtitular_pista'); expect(manifest.tools.map(t => t.name)).toContain('subtitular_pista'); expect(manifest.version).toBe('3.25.0');
  expect(c.TOOLS.find(t => t.name === 'subtitular_pista').inputSchema.required).toEqual(['nombre', 'pista']);
  expect(c.TOOLS.find(t => t.name === 'editar_animacion').inputSchema.properties.subtitular_pista).toBeTruthy();
  const g = c.callTool('guia_beagu_studio', { seccion: 'transcripcion' });
  expect(g).toContain('subtitular_pista'); expect(g).toContain('Actualizar subtítulos'); expect(g).toContain('misma caché'.replace('misma caché', 'comparten la app y el conector'));
  expect(c.callTool('guia_beagu_studio')).toContain('subtitular_pista');
});

test('la caché es la misma que la de la app: lo que transcribe el conector lo reconoce la app, y al revés (sin volver a transcribir)', async () => {
  const c = C(), f = medio('final.mp4');
  await c.callTool('transcribir_medio', { ruta: f, desde: 0, hasta: 5 });
  // la app (mismo módulo) lo encuentra con la misma clave y la identidad del archivo en la cabecera
  const id = TR.identidad(f), lista = TR.listar(cache(), id, { idioma: 'es', version: VERSION_WHISPER, modelo: 'large-v3' });
  expect(lista).toHaveLength(1); expect(lista[0]).toMatchObject({ desde: 0, hasta: 5 });
  expect(lista[0].clave).toBe(TR.clave(id, { desde: 0, hasta: 5, idioma: 'es', modelo: 'large-v3', version: VERSION_WHISPER, vocab: VOCAB }));
  expect(TR.cabecera(lista[0].json)).toMatchObject({ archivo: f, tam: 1, version: VERSION_WHISPER });
  // al revés: la app guarda una transcripción y el conector la usa (el motor de mentira fallaría con este nombre si intentara transcribir)
  const g = medio('falla.mp4'); guardaComoLaApp(g, 0, 10);
  const t = await c.callTool('transcribir_medio', { ruta: g, desde: 0, hasta: 10 });
  expect(t).toContain('guardada de antes'); expect(t).toContain('Hola a todos');
  // y un tramo contenido en uno guardado también se sirve de lo guardado, solo con sus frases
  const t2 = await c.callTool('transcribir_medio', { ruta: g, desde: 0, hasta: 4 });
  expect(t2).toContain('guardada de antes'); expect(t2).toContain('Hola a todos');
  // un tramo que no está cubierto sí se intenta de nuevo (y el motor de mentira falla por el nombre)
  await expect(Promise.resolve().then(() => c.callTool('transcribir_medio', { ruta: g, desde: 20, hasta: 30 }))).rejects.toThrow('Whisper ha fallado');
});

test('si el archivo cambia, la transcripción guardada no se reutiliza', async () => {
  const c = C(), f = medio('falla.mp4'); guardaComoLaApp(f, 0, 10);
  expect(await c.callTool('transcribir_medio', { ruta: f, desde: 0, hasta: 10 })).toContain('guardada de antes');
  fs.writeFileSync(f, 'otro contenido'); // otro tamaño
  await expect(Promise.resolve().then(() => c.callTool('transcribir_medio', { ruta: f, desde: 0, hasta: 10 }))).rejects.toThrow('Whisper ha fallado');
});

test.describe('findTranscript: solo la del archivo exacto que cubre los tramos, y avisa de lo que falta', () => {
  test('sin «transcripcion»: encuentra la guardada de ese vídeo (con el tiempo de cada palabra) y no avisa', () => {
    const c = C(), f = medio('final.mp4'); guardaComoLaApp(f, 0, 10);
    const tr = c.findTranscript(f, undefined, [[1, 4]]);
    expect(tr.guardada).toBe(true); expect(tr.avisos).toEqual([]); expect(tr.frases[0].palabras).toHaveLength(3); expect(tr.frases[0].palabras[2]).toMatchObject({ texto: 'todos', desde: 1, hasta: 1.5 });
  });
  test('varias guardadas que juntas cubren los tramos se unen; si solo cubren una parte, avisa de lo que falta', () => {
    const c = C(), f = medio('final.mp4'); guardaComoLaApp(f, 0, 6); guardaComoLaApp(f, 5, 12);
    const junto = c.findTranscript(f, undefined, [[1, 11]]);
    expect(junto.avisos).toEqual([]); expect(junto.frases.length).toBeGreaterThanOrEqual(2);
    const parcial = c.findTranscript(f, undefined, [[1, 11], [20, 25]]);
    expect(parcial.frases.length).toBeGreaterThanOrEqual(2); expect(parcial.avisos.join(' ')).toMatch(/no cubre 20,0–25,0 s[\s\S]*transcribir_medio/);
  });
  test('si el vídeo ha cambiado desde que se transcribió, no la encuentra', () => {
    const c = C(), f = medio('final.mp4'); guardaComoLaApp(f, 0, 10);
    fs.writeFileSync(f, 'xx');
    expect(c.findTranscript(f, undefined, [[1, 4]])).toBeNull();
  });
  test('un .json pasado en «transcripcion» solo vale si es de ESE archivo: otro vídeo o un vídeo cambiado dan un error claro', () => {
    const c = C(), a = medio('a.mp4', 'a'), b = medio('b.mp4', 'b'), json = guardaComoLaApp(a, 0, 10);
    expect(c.findTranscript(a, json, [[1, 4]]).frases).toHaveLength(1);
    expect(() => c.findTranscript(b, json)).toThrow(/no vale para este vídeo: es de «.*a\.mp4»/);
    fs.writeFileSync(a, 'aaa');
    expect(() => c.findTranscript(a, json)).toThrow(/ha cambiado/);
    // y avisa si no cubre los tramos pedidos
    const d = medio('d.mp4', 'd'), jd = guardaComoLaApp(d, 0, 10);
    expect(c.findTranscript(d, jd, [[5, 30]]).avisos.join(' ')).toMatch(/no cubre 10,0–30,0 s/);
  });
  test('un .srt (sin palabras) se acepta pero se avisa de que el tiempo de cada palabra se reparte a ojo; uno con palabras no avisa', () => {
    const c = C(), f = medio('final.mp4');
    fs.writeFileSync(path.join(videos, 'final.srt'), '1\n00:00:01,000 --> 00:00:03,000\nHola esto es una prueba\n');
    const tr = c.findTranscript(f);
    expect(tr.frases).toHaveLength(1); expect(tr.avisos.join(' ')).toContain('no trae el tiempo de cada palabra');
    // con una guardada completa en la caché, esa gana al .srt
    guardaComoLaApp(f, 0, 10);
    const tr2 = c.findTranscript(f, undefined, [[1, 4]]); expect(tr2.guardada).toBe(true); expect(tr2.avisos).toEqual([]);
    // una guardada que cubre solo una parte pierde frente al .srt, pero avisa de que existe
    const tr3 = c.findTranscript(f, undefined, [[1, 40]]); expect(tr3.file).toMatch(/final\.srt$/); expect(tr3.avisos.join(' ')).toMatch(/solo cubre una parte/);
  });
  test('sin nada: null', () => { expect(C().findTranscript(medio('solo.mp4'), undefined, [[0, 5]])).toBeNull(); });
});

/* ---- montar_short / crear_short_proyecto con un vídeo de verdad (ffmpeg lo genera) ---- */
const ffmpeg = () => { try { return C().findFfmpeg(); } catch (e) { return null; } };
function hazVideo(nombre) {
  const f = path.join(videos, nombre), r = spawnSync(ffmpeg().ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=8', '-f', 'lavfi', '-i', 'sine=frequency=300:d=8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f], { windowsHide: true });
  return r.status === 0 ? f : null;
}
const escenaDe = () => { const d = path.join(dir, 'app', 'inbox'); return fs.readdirSync(d).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))).find(x => x.tipo === 'animacion'); };

test('crear_short_proyecto usa solo la transcripción guardada del vídeo (con tiempos por palabra) y avisa si solo hay un .srt', async () => {
  test.skip(!ffmpeg(), 'No hay ffmpeg instalado');
  const v = hazVideo('toma.mp4'); test.skip(!v, 'ffmpeg sin libx264');
  const c = C(), guion = { video: v, nombre: 'prueba-i3', tramos: [{ desde: 0, hasta: 3, encuadre: 'recorte' }], publicacion: { titulo: 'x' } };
  // con la guardada (hecha por la app): subtítulos con las palabras exactas, sin avisos de tiempos
  guardaComoLaApp(v, 0, 8);
  let txt = await c.callTool('crear_short_proyecto', { guion });
  expect(txt).toContain('Proyecto del short creado'); expect(txt).not.toContain('no trae el tiempo de cada palabra');
  const sub = escenaDe().escena.layers.find(L => L.type === 'subtitulos');
  expect(sub.cues.flatMap(q => q.palabras.map(w => w.texto))).toEqual(['Hola', 'a', 'todos']);
  // sin la guardada (el vídeo cambió) y con un .srt al lado: avisa claramente
  fs.rmSync(path.join(cache()), { recursive: true, force: true });
  fs.writeFileSync(path.join(videos, 'toma.srt'), '1\n00:00:01,000 --> 00:00:03,000\nHola esto es una prueba\n');
  txt = await c.callTool('crear_short_proyecto', { guion, nombre: 'Short · srt' });
  expect(txt).toContain('no trae el tiempo de cada palabra');
  // sin nada de nada: lo dice
  fs.rmSync(path.join(videos, 'toma.srt'));
  txt = await c.callTool('crear_short_proyecto', { guion, nombre: 'Short · nada' });
  expect(txt).toMatch(/Sin subtítulos[\s\S]*transcribir_medio/);
});

/* ---- subtitular_pista: la orden para la app ---- */
test('subtitular_pista deja una orden «subtitular» para la app (y editar_animacion también) y avisa de lo que no cuadra', () => {
  const c = C(), inbox = path.join(dir, 'app', 'inbox'); fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'proyectos.json'), JSON.stringify({ actualizado: '2026-10-30T10:00:00Z', proyectos: [
    { tipo: 'animacion', nombre: 'Short · rutas', deClaude: true, dur: 30, capas: [{ i: 0, tipo: 'video', nombre: 'Tramo 1', start: 0, end: 10, pista: 'V1' }, { i: 1, tipo: 'audio', nombre: 'Sonido tramo 1', start: 0, end: 10, pista: 'A1' }] },
    { tipo: 'animacion', nombre: 'A mano', deClaude: false },
  ] }));
  const orden = () => JSON.parse(fs.readFileSync(path.join(inbox, JSON.parse(fs.readFileSync(path.join(inbox, 'index.json'), 'utf8')).items.at(-1).file), 'utf8'));
  const t = c.callTool('subtitular_pista', { nombre: 'Short · rutas', pista: 'a1' });
  expect(t).toContain('subtitulará la pista A1'); expect(t).toContain('transcribe SOLO el trozo que falte');
  expect(orden()).toMatchObject({ tipo: 'editar', modulo: 'animacion', nombre: 'Short · rutas', cambios: { subtitular: { pista: 'A1', idioma: 'es' } } });
  // por editar_animacion, con idioma
  c.callTool('editar_animacion', { nombre: 'Short · rutas', subtitular_pista: 'A1', idioma: 'en' });
  expect(orden().cambios.subtitular).toEqual({ pista: 'A1', idioma: 'en' });
  // una pista sin clips con sonido: se avisa (la orden se deja igualmente)
  expect(c.callTool('subtitular_pista', { nombre: 'Short · rutas', pista: 'A2' })).toContain('no hay clips de audio ni de vídeo en la pista A2');
  // errores: pista mal escrita
  expect(() => c.callTool('subtitular_pista', { nombre: 'Short · rutas', pista: 'banda sonora' })).toThrow(/subtitular_pista debe ser/);
});
