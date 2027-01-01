// Mejora H.2: transcribir_medio en el conector de Claude (sin navegador ni Whisper de verdad: usa el de mentira de tests/fixtures/motor-falso.cjs).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
// el conector guarda en memoria el Whisper que cargó la primera vez (real o de mentira): se descarta al empezar y al acabar
const olvidarConector = () => { try { delete require.cache[require.resolve(SERVER)]; } catch (e) { /* no estaba cargado */ } };
test.beforeAll(olvidarConector); test.afterAll(olvidarConector);
let dir, videos;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-trans-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  videos = path.join(dir, 'videos'); fs.mkdirSync(videos);
  process.env.BEAGU_STUDIO_DIR = dir; process.env.BEAGU_MOTOR_FALSO = path.join(__dirname, 'fixtures', 'motor-falso.cjs');
});
test.afterEach(() => { for (const k of ['BEAGU_STUDIO_DIR', 'BEAGU_MOTOR_FALSO', 'BEAGU_TRANSCRIPCION_ESPERA', 'FALSO_SIN_WHISPER']) delete process.env[k]; fs.rmSync(dir, { recursive: true, force: true }); });
const medio = nombre => { const f = path.join(videos, nombre); fs.writeFileSync(f, 'x'); return f; };

test('transcribir_medio está en la lista de herramientas, en el manifest y en la guía, con la misma versión', () => {
  const c = C();
  expect(c.TOOLS.map(t => t.name)).toContain('transcribir_medio');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
  expect(manifest.tools.map(t => t.name)).toContain('transcribir_medio');
  expect(manifest.version).toBe('3.25.0');
  expect(fs.readFileSync(SERVER, 'utf8')).toContain("const VERSION = '3.25.0'");
  expect(c.TOOLS.find(t => t.name === 'transcribir_medio').inputSchema.required).toEqual(['ruta']);
  const guia = c.callTool('guia_beagu_studio', { seccion: 'transcripcion' });
  expect(guia).toContain('transcribir_medio'); expect(guia).toContain('Programas que usa'); expect(guia).toContain('app\\medios\\transcripciones\\');
  expect(c.callTool('guia_beagu_studio')).toContain('transcribir_medio');
  expect(c.callTool('guia_beagu_studio', { seccion: 'todo' })).toContain('Transcribir con Whisper');
});

test('transcribir_medio devuelve las frases con sus segundos, guarda el .json con las palabras y el .srt, y la segunda vez ni lo vuelve a hacer', async () => {
  const c = C(), f = medio('final.mp4');
  const t = await c.callTool('transcribir_medio', { ruta: f, detalle: 'palabras' });
  expect(t).toContain('[0,5–2,5] Hola a todos, bienvenidos.'); expect(t).toContain('[3,0–4,4] Hoy toca pierna'); expect(t).toContain('Hola@0,5');
  expect(t).toContain('Whisper large-v3, CPU');
  const salida = path.join(dir, 'app', 'medios', 'transcripciones');
  const [json, srt] = ['.json', '.srt'].map(e => fs.readdirSync(salida).find(n => n.endsWith(e)));
  expect(json).toMatch(/^final-[0-9a-f]{10}\.json$/);
  const j = JSON.parse(fs.readFileSync(path.join(salida, json), 'utf8'));
  expect(j.frases[0].palabras).toHaveLength(4); expect(j.archivo).toBe(f);
  expect(fs.readFileSync(path.join(salida, srt), 'utf8')).toContain('00:00:00,500 --> 00:00:02,500\nHola a todos, bienvenidos.');
  expect(t).toContain(path.join(salida, json));
  // la misma petición se contesta con lo guardado, sin volver a transcribir
  const otra = await c.callTool('transcribir_medio', { ruta: f });
  expect(otra).toContain('guardada de antes'); expect(otra).toContain('Hola a todos');
  // sin detalle, sin las palabras en el texto
  expect(otra).not.toContain('Hola@');
});

test('si tarda, devuelve el avance y al volver a llamar con lo mismo sigue la misma transcripción hasta el final', async () => {
  process.env.BEAGU_TRANSCRIPCION_ESPERA = '150';
  const c = C(), f = medio('pausa.mp4');
  const a = await c.callTool('transcribir_medio', { ruta: f, desde: 10, hasta: 20 });
  expect(a).toContain('Sigue transcribiendo «pausa.mp4»'); expect(a).toMatch(/\d+ %/); expect(a).toContain('mismos argumentos');
  process.env.BEAGU_TRANSCRIPCION_ESPERA = '20000';
  const b = await c.callTool('transcribir_medio', { ruta: f, desde: 10, hasta: 20 });
  expect(b).toContain('Transcripción (es, Whisper large-v3'); expect(b).toContain('[10,5–12,5]'); // el fragmento empieza en el segundo 10 del archivo
});

test('errores claros: sin ruta, archivo que no existe, no es vídeo, tramo mal, Whisper sin instalar o que falla', async () => {
  const c = C(), f = medio('final.mp4');
  await expect(Promise.resolve().then(() => c.callTool('transcribir_medio', {}))).rejects.toThrow('Falta «ruta»');
  await expect(Promise.resolve().then(() => c.callTool('transcribir_medio', { ruta: path.join(videos, 'no.mp4') }))).rejects.toThrow('No existe');
  const txt = path.join(videos, 'notas.txt'); fs.writeFileSync(txt, 'x');
  await expect(Promise.resolve().then(() => c.callTool('transcribir_medio', { ruta: txt }))).rejects.toThrow('no es un vídeo ni un audio');
  await expect(Promise.resolve().then(() => c.callTool('transcribir_medio', { ruta: f, desde: 20, hasta: 10 }))).rejects.toThrow('«hasta» tiene que ser mayor');
  await expect(Promise.resolve().then(() => c.callTool('transcribir_medio', { ruta: medio('falla.mp4') }))).rejects.toThrow('Whisper ha fallado');
  process.env.FALSO_SIN_WHISPER = '1';
  await expect(Promise.resolve().then(() => c.callTool('transcribir_medio', { ruta: f }))).rejects.toThrow(/Falta el modelo de Whisper/);
  // y un audio sí vale
  delete process.env.FALSO_SIN_WHISPER;
  expect(await c.callTool('transcribir_medio', { ruta: medio('voz.m4a') })).toContain('Hola a todos');
});

test('los subtítulos de montar_short usan el tiempo exacto de cada palabra cuando la transcripción lo trae (.json de transcribir_medio)', async () => {
  const c = C(), f = medio('final.mp4');
  const t = await c.callTool('transcribir_medio', { ruta: f });
  const json = /(\S+\.json)/.exec(t)[1];
  const tr = c.findTranscript(f, json);
  expect(tr.frases[0].palabras[2]).toMatchObject({ texto: 'todos,', desde: 1.0, hasta: 1.5 });
  // un tramo del segundo 0 al 5 del vídeo, tal cual en el short
  const words = c.shortWords(tr.frases, [{ desde: 0, hasta: 5, off: 0, len: 5 }]);
  expect(words.map(w => w.w)).toEqual(['Hola', 'a', 'todos,', 'bienvenidos.', 'Hoy', 'toca', 'pierna']);
  expect(words[2].s).toBeCloseTo(1.0); expect(words[2].e).toBeCloseTo(1.5); // exacto, no repartido por la longitud
  expect(words[3].s).toBeCloseTo(1.6); // el hueco entre «todos,» y «bienvenidos.» se respeta
  // con un .srt (sin palabras) sigue repartiendo por la longitud, como siempre
  const srt = path.join(dir, 'x.srt'); fs.writeFileSync(srt, '1\n00:00:01,000 --> 00:00:03,000\nHola esto es una prueba\n');
  const w2 = c.shortWords(c.findTranscript(f, srt).frases, [{ desde: 0, hasta: 5, off: 0, len: 5 }]);
  expect(w2).toHaveLength(5); expect(w2[0].s).toBeCloseTo(1);
});
