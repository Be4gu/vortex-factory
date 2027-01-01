// Fase O.9 (conector): leer, ver y editar cualquier proyecto (F-30), explorar_videos (F-31), shorts por lotes (F-10)
// y varios vídeos de origen, planos de apoyo y origen vertical (F-8).
// La lógica va con proyectos y copias simulados; los montajes, con vídeos de juguete que se generan con ffmpeg (si no hay ffmpeg, se saltan).
// La app (copia de seguridad antes de editar un proyecto de Ana) se prueba con el servidor de desarrollo de Vite y el servidor de Node de verdad.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
const ffmpeg = () => { try { return C().findFfmpeg(); } catch (e) { return null; } };

let dir, tmp;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fo9-'));
  fs.mkdirSync(path.join(dir, 'app', 'inbox'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  tmp = path.join(dir, 'videos'); fs.mkdirSync(tmp, { recursive: true });
  process.env.BEAGU_STUDIO_DIR = dir; process.env.BEAGU_SHORTS_DIR = path.join(dir, 'shorts');
});
test.afterEach(() => { for (const k of ['BEAGU_STUDIO_DIR', 'BEAGU_SHORTS_DIR', 'BEAGU_VIDEOS_DIR', 'BEAGU_LOTE_ESPERA']) delete process.env[k]; fs.rmSync(dir, { recursive: true, force: true }); });

/* ---------- F-30: copias y proyectos simulados ---------- */
const dos = n => String(n).padStart(2, '0');
const nombreCopia = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}_${dos(d.getHours())}${dos(d.getMinutes())}`;
const DATA_URL = 'data:image/png;base64,' + 'A'.repeat(5000);
const reg = (name, kind, doc, extra = {}) => ({ id: 'id-' + name, schemaVersion: 1, kind, name, updated: Date.now() - 3600e3, doc, thumb: DATA_URL, ...extra });
const docMano = () => ({
  bg: 'solido', bgColor: '#102030', dur: 8, fps: 30,
  tracks: [{ id: 't1', kind: 'video', name: 'V1' }, { id: 't2', kind: 'audio', name: 'A1' }],
  media: [{ id: 'm1', kind: 'video', name: 'ruta.mp4', file: 'medios/ruta.mp4', w: 1920, h: 1080, dur: 60 }],
  layers: [
    { type: 'text', text: 'LA MOCHILA\nMES 3', x: 960, y: 300, size: 120, start: 0.5, end: 6, track: 't1' },
    { type: 'shape', name: 'Subrayado', shape: 'underline', x: 960, y: 420, w: 600, h: 40, start: 1, end: 6, track: 't1' },
    { type: 'video', src: 'm1', start: 0, end: 8, track: 't1' },
    { type: 'image', src: 'foto1', x: 400, y: 500, w: 300, h: 300, start: 0, end: 8, track: 't1', dataUrl: DATA_URL },
  ],
});
function escribirCopia(extraProyectos = [], d = new Date()) {
  const proyectos = [reg('Intro a mano', 'motion', docMano()), reg('Miniatura de ayer', 'thumb', { bgType: 'color', bg1: '#112233', layers: [{ type: 'text', text: 'HOLA' }] }), reg('Ruta', 'motion', { dur: 4, layers: [{ type: 'text', name: 'título', text: 'RUTA', start: 0, end: 4 }] }, { claude: true }), ...extraProyectos];
  const nombre = nombreCopia(d);
  fs.mkdirSync(path.join(dir, 'app', 'copias'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'app', 'copias', nombre + '.json'), JSON.stringify({ app: 'beagu-studio', tipo: 'copia', version: 1, fecha: d.toISOString(), proyectos, imagenes: [] }));
  return nombre;
}
const listaProyectos = proyectos => fs.writeFileSync(path.join(dir, 'app', 'inbox', 'proyectos.json'), JSON.stringify({ actualizado: new Date().toISOString(), proyectos }));
const ordenes = () => { const inbox = path.join(dir, 'app', 'inbox'), idx = JSON.parse(fs.readFileSync(path.join(inbox, 'index.json'), 'utf8')); return idx.items.map(i => JSON.parse(fs.readFileSync(path.join(inbox, i.file), 'utf8'))); };

test('F-30 leer_proyecto: capas y documento compacto de un proyecto hecho a mano, desde la copia más reciente', () => {
  const c = C(), copia = escribirCopia();
  const t = c.callTool('leer_proyecto', { nombre: 'intro a MANO' }); // sin importar mayúsculas
  expect(t).toContain('«Intro a mano» (animación, hecha a mano;'); expect(t).toContain(`copia de seguridad ${copia}`);
  expect(t).toContain('0 text «LA MOCHILA» [V1] 0,5–6 s'); // el nombre que ve Ana en la lista de capas
  expect(t).toContain('1 shape «Subrayado» [V1] 1–6 s'); expect(t).toContain('2 video «ruta.mp4»'); expect(t).toContain('3 image «Imagen»');
  expect(t).toContain('"text":"LA MOCHILA\\nMES 3"');
  expect(t).not.toContain('AAAAAAAA'); expect(t).toContain('«datos incrustados, '); // la imagen incrustada y la miniatura no se vuelcan
  expect(t).not.toContain('"thumb"');
  expect(t).toContain('editar_animacion');
  // una sola capa, entera
  const capa = c.callTool('leer_proyecto', { nombre: 'Intro a mano', capa: 'Subrayado' });
  expect(capa).toContain('"shape":"underline"'); expect(capa).not.toContain('LA MOCHILA');
  expect(c.callTool('leer_proyecto', { nombre: 'Intro a mano', capa: 0 })).toContain('"size":120');
  expect(() => c.callTool('leer_proyecto', { nombre: 'Intro a mano', capa: 'Nada' })).toThrow(/No hay ninguna capa «Nada».*Capas:\n0 text/s);
  // miniatura, y una parte del nombre si es única
  expect(c.callTool('leer_proyecto', { nombre: 'ayer' })).toContain('«Miniatura de ayer» (miniatura, hecha a mano;');
  expect(c.callTool('leer_proyecto', { nombre: 'Ruta' })).toContain('creada por Claude');
});

test('F-30 leer_proyecto: errores claros, aviso de cambios posteriores a la copia y documentos enormes', () => {
  const c = C();
  expect(() => c.callTool('leer_proyecto', { nombre: 'X' })).toThrow(/Todavía no hay copias de seguridad/);
  escribirCopia([reg('Corto 1', 'motion', { dur: 2, layers: [] }), reg('Corto 2', 'motion', { dur: 2, layers: [] })]);
  expect(() => c.callTool('leer_proyecto', { nombre: 'No existe' })).toThrow(/No hay ningún proyecto «No existe» en la copia del .*Hay: «Intro a mano» \(animación\)/s);
  expect(() => c.callTool('leer_proyecto', { nombre: 'Corto' })).toThrow(/No hay ningún proyecto «Corto»/); // «Corto» es parte de dos nombres: ambiguo
  expect(() => c.callTool('leer_proyecto', {})).toThrow('Falta «nombre»');
  // la app ha cambiado el proyecto después de la copia
  listaProyectos([{ tipo: 'animacion', nombre: 'Intro a mano', deClaude: false, actualizado: new Date(Date.now() + 600e3).toISOString() }]);
  expect(c.callTool('leer_proyecto', { nombre: 'Intro a mano' })).toContain('OJO: la app ha cambiado este proyecto');
  // un documento enorme: solo la escena y las capas en lista; la capa suelta sí se pide
  const muchas = Array.from({ length: 150 }, (_, i) => ({ type: 'text', name: 'Capa ' + i, text: 'x'.repeat(380), start: 0, end: 2 }));
  fs.rmSync(path.join(dir, 'app', 'copias'), { recursive: true });
  escribirCopia([reg('Enorme', 'motion', { dur: 5, layers: muchas })]);
  const t = c.callTool('leer_proyecto', { nombre: 'Enorme' });
  expect(t).toContain('El documento es muy largo'); expect(t).toContain('149 text «Capa 149»'); expect(t.length).toBeLessThan(20000);
  expect(c.callTool('leer_proyecto', { nombre: 'Enorme', capa: 'Capa 7' })).toContain('"name":"Capa 7"');
});

test('F-30 compactarDoc: quita miniaturas, imágenes incrustadas, listas largas de números y textos larguísimos', () => {
  const c = C();
  const r = c.compactarDoc({ thumb: 'x', a: 'data:image/png;base64,' + 'B'.repeat(900), b: Array.from({ length: 500 }, (_, i) => i), c: 'y'.repeat(2000), d: Array.from({ length: 300 }, (_, i) => ({ i })), e: [1, 2, 3], f: { thumb: 1, g: null } });
  expect(r.thumb).toBeUndefined(); expect(r.a).toMatch(/^«datos incrustados, \d+ caracteres»$/); expect(r.b).toBe('«500 números»');
  expect(r.c.length).toBeLessThan(500); expect(r.c).toContain('2000 caracteres'); expect(r.d).toHaveLength(121); expect(r.d[120]).toBe('«… y 180 más»');
  expect(r.e).toEqual([1, 2, 3]); expect(r.f).toEqual({ g: null });
});

test('F-30 editar_animacion con un proyecto hecho a mano: avisa de la copia previa, comprueba las capas con la copia y marca la orden', () => {
  const c = C(); escribirCopia();
  listaProyectos([{ tipo: 'animacion', nombre: 'Intro a mano', deClaude: false, actualizado: '2020-01-01T00:00:00Z' }, { tipo: 'animacion', nombre: 'Ruta', deClaude: true, actualizado: '2020-01-01T00:00:00Z', capas: [{ i: 0, tipo: 'text', nombre: 'título' }] }]);
  const r = c.callTool('editar_animacion', { nombre: 'Intro a mano', capas: [{ capa: 'Subrayado', start: 2 }, { capa: 'Nada', start: 1 }, { capa: 3, x: 500 }] });
  expect(r).toContain('Orden enviada: la app editará «Intro a mano»');
  expect(r).toContain('la hizo Ana a mano: la app guardará antes una copia de seguridad');
  expect(r).toContain('no hay ninguna capa «Nada»'); expect(r).not.toContain('no hay ninguna capa «Subrayado»'); expect(r).not.toContain('no hay ninguna capa «3»');
  const o = ordenes().pop();
  expect(o).toMatchObject({ tipo: 'editar', nombre: 'Intro a mano', modulo: 'animacion', aMano: true });
  expect(o.cambios.capas).toHaveLength(3);
  // la de Claude no lleva la marca
  c.callTool('editar_animacion', { nombre: 'Ruta', escena: { dur: 6 } });
  expect(ordenes().pop().aMano).toBeUndefined();
  // sin copia donde comprobar las capas, se edita igual y se dice
  fs.rmSync(path.join(dir, 'app', 'copias'), { recursive: true });
  expect(c.callTool('editar_animacion', { nombre: 'Intro a mano', escena: { dur: 9 } })).toContain('No hay copia donde comprobar sus capas');
  // subtitular_pista también vale con un proyecto de Ana
  expect(c.callTool('subtitular_pista', { nombre: 'Intro a mano', pista: 'A1' })).toContain('Orden enviada');
  expect(ordenes().pop()).toMatchObject({ aMano: true, cambios: { subtitular: { pista: 'A1' } } });
});

test('F-30 ver_proyecto: pinta con el motor de la app un proyecto de la copia (navegador sin ventana)', async () => {
  const c = C(), dist = path.join(__dirname, '..', 'dist');
  test.skip(!c.findBrowser(), 'No hay Brave, Chrome ni Edge instalados'); test.skip(!fs.existsSync(path.join(dist, 'vista.html')), 'Falta compilar la app (npm run build)');
  escribirCopia([reg('Rojo a mano', 'motion', { bg: 'solido', bgColor: '#000000', dur: 3, layers: [{ type: 'shape', shape: 'rect', x: 960, y: 540, w: 1920, h: 1080, fill: '#FF0000', start: 0, end: 3 }] })]);
  fs.symlinkSync(dist, path.join(dir, 'app', 'dist'), 'junction');
  const r = await c.callTool('ver_proyecto', { nombre: 'Rojo a mano', tiempos: [0.5, 2] });
  const img = r.content.find(x => x.type === 'image'), buf = Buffer.from(img.data, 'base64');
  expect(buf.subarray(0, 2).toString('hex')).toBe('ffd8'); expect(buf.length).toBeGreaterThan(3000);
  expect(r.content.find(x => x.type === 'text').text).toContain('«Rojo a mano» (animación), pintado con el motor de Beagu Studio desde la copia');
  await expect(c.callTool('ver_proyecto', { nombre: 'No hay' })).rejects.toThrow(/No hay ningún proyecto/);
});

/* ---------- vídeos de juguete (ffmpeg) ---------- */
function crearVideo(file, { w, h, dur = 2, audio = true, color = 'blue', caja = 0, hz = 440 }) {
  const f = ffmpeg(), vf = caja ? `drawbox=x=(iw-${caja})/2:y=(ih-${caja})/2:w=${caja}:h=${caja}:color=white:t=fill` : 'null';
  execFileSync(f.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${w}x${h}:r=25:d=${dur}`, ...(audio ? ['-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${dur}`] : []),
    '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', ...(audio ? ['-c:a', 'aac'] : ['-an']), '-shortest', file], { windowsHide: true });
  return file;
}
/* un fotograma del MP4 en bruto: { w, h, rgb: Buffer } o un solo pixel (x, y) */
function pixel(file, t, x, y) {
  const f = ffmpeg(), b = execFileSync(f.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=1:1:${x}:${y},format=rgb24`, '-f', 'rawvideo', '-'], { windowsHide: true });
  return [b[0], b[1], b[2]];
}
/* el rectángulo que ocupan los pixeles claros de un fotograma */
function cajaBlanca(file, t, w = 1080, h = 1920) {
  const f = ffmpeg(), b = execFileSync(f.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'format=gray', '-f', 'rawvideo', '-'], { windowsHide: true, maxBuffer: 1 << 26 });
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (b[y * w + x] > 160) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { ancho: x1 - x0 + 1, alto: y1 - y0 + 1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
const sondear = file => { const f = ffmpeg(); return JSON.parse(execFileSync(f.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { windowsHide: true }).toString()); };
const PUB = { titulo: 'Prueba', descripcion: 'x', hashtags: ['a'] };
const G = (extra) => ({ nombre: 'o9', subtitulos: false, sujeto: false, publicacion: PUB, ...extra });
const mp4s = () => fs.readdirSync(process.env.BEAGU_SHORTS_DIR).filter(f => f.endsWith('.mp4'));
const rojo = ([r, g, b]) => r > 200 && g < 70 && b < 70, verde = ([r, g, b]) => g > 100 && r < 90 && b < 90, azul = ([r, g, b]) => b > 200 && r < 70 && g < 90;

/* ---------- F-31: explorar_videos ---------- */
test.describe('F-31 explorar_videos', () => {
  test.skip(!ffmpeg(), 'No hay ffmpeg');
  test('lista duración, resolución, vertical, HDR, transcrito y fecha; solo dentro de las carpetas permitidas', async () => {
    const A = path.join(tmp, 'Brutos'), B = path.join(tmp, 'Exportados'), otra = path.join(dir, 'secreta');
    for (const d of [A, B, otra]) fs.mkdirSync(d, { recursive: true });
    const h = crearVideo(path.join(A, 'paisaje.mp4'), { w: 320, h: 180, dur: 2 }), v = crearVideo(path.join(A, 'Vertical grabado.mp4'), { w: 180, h: 320, dur: 3, audio: false });
    crearVideo(path.join(otra, 'privado.mp4'), { w: 160, h: 90, dur: 1 });
    fs.writeFileSync(path.join(A, 'paisaje.srt'), '1\n00:00:00,000 --> 00:00:01,000\nhola\n');
    fs.writeFileSync(path.join(B, 'notas.txt'), 'no es un vídeo');
    process.env.BEAGU_VIDEOS_DIR = `${A};${B}`;
    const c = C(), t = await c.callTool('explorar_videos', {});
    expect(t).toContain('2'); expect(t).toContain(h); expect(t).toContain(v); expect(t).not.toContain('privado'); expect(t).not.toContain('notas.txt');
    expect(t).toMatch(/paisaje\.mp4\n {2}0:02 · 320×180 · 25 fps · .* · \d+ MB · SDR · con sonido · transcrito: sí \(\.srt junto al vídeo\)/);
    expect(t).toMatch(/Vertical grabado\.mp4\n {2}0:03 · 180×320 VERTICAL · 25 fps · .* · SDR · sin sonido · transcrito: no/);
    // una caché de Whisper de la app (medios/transcripciones) también cuenta
    const st = fs.statSync(v), td = path.join(dir, 'app', 'medios', 'transcripciones'); fs.mkdirSync(td, { recursive: true });
    fs.writeFileSync(path.join(td, 'vertical-0123456789.json'), JSON.stringify({ archivo: v, clave: '0123456789', tam: st.size, mtime: Math.round(st.mtimeMs), version: 1, idioma: 'es', modelo: 'x', duracion: 3, desde: 0, frases: [] }));
    expect(await c.callTool('explorar_videos', {})).toMatch(/Vertical grabado\.mp4\n.*transcrito: Whisper \(0:00–0:03\)/);
    // filtros: texto y carpeta (una subcarpeta de las permitidas); fuera de ellas, error
    expect(await c.callTool('explorar_videos', { texto: 'vertical' })).not.toContain('paisaje.mp4');
    expect(await c.callTool('explorar_videos', { carpeta: B })).toContain('(ninguno)');
    await expect(c.callTool('explorar_videos', { carpeta: otra })).rejects.toThrow(/no está en las carpetas permitidas/);
    await expect(c.callTool('explorar_videos', { carpeta: path.join(A, '..', 'secreta') })).rejects.toThrow(/no está en las carpetas permitidas/);
    await expect(c.callTool('explorar_videos', { carpeta: A + '-otra' })).rejects.toThrow(/no está en las carpetas permitidas/);
    expect(await c.callTool('explorar_videos', { limite: 1 })).toContain('se muestran 1');
  });
  test('una carpeta configurada que no existe no falla: lista vacía', async () => {
    process.env.BEAGU_VIDEOS_DIR = path.join(dir, 'no-existe-nada');
    expect(await C().callTool('explorar_videos', {})).toContain('(ninguno)');
  });
});

/* ---------- F-8: lógica pura ---------- */
test.describe('F-8 lógica', () => {
  const VA = { file: 'A.mp4', w: 1920, h: 1080, dur: 60, audio: { codec: 'aac' } }, VB = { file: 'B.mp4', w: 1080, h: 1920, dur: 30, audio: null };
  const tr = (gi, off, len, vid = VA) => ({ i: gi, gi, off, len, desde: 0, hasta: len, vid });
  const sonda = async r => ({ 'A.mp4': VA, 'B.mp4': VB }[r] || (() => { throw new Error('No existe el vídeo «' + r + '».'); })());
  const apoyo = (lista, tramos = [tr(0, 0, 8), tr(1, 8, 6, VB)], avisos = []) => C().parseApoyos(lista, tramos, VA, sonda, C().shortProfile(), avisos);

  test('parseApoyos: pone cada plano en segundos del short, recorta lo que pasa del tramo y avisa', async () => {
    const avisos = [], r = await apoyo([{ video: 'B.mp4', desde: 2, hasta: 4, sobre: 0, en: 3 }, { desde: 10, hasta: 20, sobre: 1, en: 1, encuadre: 'zona', zona: [0, 0, 0.5, 0.5] }], undefined, avisos);
    expect(r.map(a => [a.off, a.len, a.desde, a.hasta, a.modo, a.vid.file, a.sobre])).toEqual([[3, 2, 2, 4, 'recorte', 'B.mp4', 0], [9, 5, 10, 15, 'zona', 'A.mp4', 1]]);
    expect(avisos.join('\n')).toContain('apoyo[1]: dura 10,0 s y al tramo 1 le quedan 5,0 s desde «en»: se corta ahí.');
    expect(await apoyo(undefined)).toEqual([]); expect(await apoyo(null)).toEqual([]);
  });
  test('parseApoyos: sobre un tramo que se acortó con silencios, «en» cuenta sobre el tramo ya acortado', async () => {
    const tramos = [{ ...tr(0, 0, 2), desde: 5, hasta: 7 }, { ...tr(0, 2, 3), desde: 9, hasta: 12 }, tr(1, 5, 4)]; // el tramo 0 son dos trozos: 0–5 s del short
    const r = await apoyo([{ desde: 0, hasta: 10, sobre: 0, en: 1 }], tramos);
    expect(r[0]).toMatchObject({ off: 1, len: 4 });
  });
  test('parseApoyos: los errores se juntan y dicen en qué apoyo', async () => {
    const e = async l => { try { await apoyo(l); } catch (x) { return x.message; } return ''; };
    expect(await e('x')).toContain('«apoyo» tiene que ser una lista');
    expect(await e([{ desde: 1, hasta: 3 }])).toContain('apoyo[0]: «sobre» tiene que ser el número del tramo del guion');
    expect(await e([{ desde: 1, hasta: 3, sobre: 5 }])).toContain('(0 a 1)');
    expect(await e([{ desde: 3, hasta: 3.05, sobre: 0 }])).toContain('«desde» y «hasta» tienen que ser segundos');
    expect(await e([{ desde: 1, hasta: 3, sobre: 0, en: 8 }])).toContain('«en» (8,0 s) cae fuera del tramo 0');
    expect(await e([{ desde: 1, hasta: 3, sobre: 0, encuadre: 'partido' }])).toContain('recorte, entero o zona');
    expect(await e([{ desde: 1, hasta: 3, sobre: 0, encuadre: 'zona' }])).toContain('«zona» tiene que ser [x, y, w, h]');
    expect(await e([{ video: 'C.mp4', desde: 1, hasta: 3, sobre: 0 }])).toContain('apoyo[0]: No existe el vídeo «C.mp4»');
    expect(await e([{ desde: 1, hasta: 4, sobre: 0, en: 1 }, { desde: 5, hasta: 7, sobre: 0, en: 2 }])).toContain('apoyo[1] se solapa con apoyo[0]');
    expect(await e(Array.from({ length: 41 }, () => ({})))).toContain('Máximo 40');
  });
  test('shortWords: la palabra de una frase de un vídeo solo cae en tramos de ese vídeo', () => {
    const c = C(), tramos = [{ ...tr(0, 0, 5), desde: 10, hasta: 15 }, { ...tr(1, 5, 5, VB), desde: 10, hasta: 15 }];
    const fr = [{ desde: 11, hasta: 12, texto: 'hola mundo', palabras: [{ texto: 'hola', desde: 11, hasta: 11.4 }, { texto: 'mundo', desde: 11.5, hasta: 12 }], v: 'B.mp4' }, { desde: 12, hasta: 13, texto: 'sin v', v: undefined }];
    const w = c.shortWords(fr, tramos);
    expect(w.filter(x => x.frase === 0).map(x => [x.w, +x.s.toFixed(2)])).toEqual([['hola', 6], ['mundo', 6.5]]); // en el tramo del vídeo B (empieza en 5 s del short)
    expect(w.filter(x => x.frase === 1).every(x => x.s < 5)).toBe(true); // sin vídeo: el primer tramo que lo cubre
  });
  test('quitarSilencios: cada tramo usa la transcripción de SU vídeo (un Map por vídeo)', async () => {
    const c = C(), palabras = (a, b) => [{ palabras: [{ texto: 'a', desde: a, hasta: a + 1 }, { texto: 'b', desde: b, hasta: b + 1 }] }];
    const tramos = [{ ...tr(0, 0, 10), sil: { minimo: 0.35, margen: 0.08, ruido: -35 } }, { ...tr(1, 10, 10, VB), sil: { minimo: 0.35, margen: 0.08, ruido: -35 } }].map(t => ({ ...t, desde: 0, hasta: 10, zoom: 1 }));
    const txs = new Map([['A.mp4', { frases: palabras(0, 6) }], ['B.mp4', { frases: palabras(0, 3) }]]);
    const r = await c.quitarSilencios(tramos, VA, txs, null, []);
    const deA = r.filter(t => t.vid === VA), deB = r.filter(t => t.vid === VB);
    expect(deA.map(t => [t.desde, t.hasta].map(v => +v.toFixed(2)))).toEqual([[0, 1.08], [5.92, 7.08]]); // palabras de A: 0–1 y 6–7 (con 0,08 s de margen)
    expect(deB.map(t => [t.desde, t.hasta].map(v => +v.toFixed(2)))).toEqual([[0, 1.08], [2.92, 4.08]]); // palabras de B: 0–1 y 3–4
    expect(r.map(t => t.i)).toEqual([0, 1, 2, 3]); expect(r[2].off).toBeCloseTo(r[0].len + r[1].len, 5);
  });
  test('encuadre de un origen vertical: 9:16 se llena sin recortar y 3:4 recorta lo que sobra, siempre con la proporción 9:16', () => {
    const c = C(), crop = g => g.match(/crop=(\d+):(\d+):(\d+):(\d+)/).slice(1).map(Number);
    const base = { modo: 'recorte', x: 0.5, y: 0.5, zoom: 1, prof: c.shortProfile() };
    expect(crop(c.frameGraph(base, { w: 1080, h: 1920 }, 'a', 'b', 0))).toEqual([1080, 1920, 0, 0]); // 9:16: todo
    expect(crop(c.frameGraph(base, { w: 2160, h: 3840 }, 'a', 'b', 0))).toEqual([2160, 3840, 0, 0]);
    const [cw, ch, cx, cy] = crop(c.frameGraph(base, { w: 1512, h: 2016 }, 'a', 'b', 0)); // 3:4
    expect(ch).toBe(2016); expect(cw / ch).toBeCloseTo(9 / 16, 2); expect(cx).toBe(Math.round((1512 - cw) / 2)); expect(cy).toBe(0);
    const [hw, hh] = crop(c.frameGraph(base, { w: 1920, h: 1080 }, 'a', 'b', 0)); expect(hw / hh).toBeCloseTo(9 / 16, 2); // horizontal, como siempre
    // «entero» con vertical: cabe sin deformar (la proporción de lo que se pone es la del origen)
    const g = c.frameGraph({ ...base, modo: 'entero' }, { w: 1080, h: 1920 }, 'a', 'b', 0), m = g.match(/\[fgf?0?\]crop=(\d+):(\d+):0:0,scale=(\d+):(\d+)/) || g.match(/crop=1080:1920:0:0,scale=(\d+):(\d+)/);
    expect(m).toBeTruthy(); const [sw, sh] = m.slice(-2).map(Number); expect(sw / sh).toBeCloseTo(1080 / 1920, 2);
  });
});

/* ---------- F-8 y F-10: montajes de verdad con vídeos de juguete ---------- */
test.describe('F-8 y F-10 con ffmpeg', () => {
  test.skip(!ffmpeg(), 'No hay ffmpeg');
  test.describe.configure({ timeout: 120000 });
  let rojoH, verdeH, azulV, v34;
  test.beforeEach(() => {
    rojoH = crearVideo(path.join(tmp, 'rojo.mp4'), { w: 640, h: 360, dur: 6, color: 'red', hz: 440 });
    verdeH = crearVideo(path.join(tmp, 'verde.mp4'), { w: 640, h: 360, dur: 6, color: 'green', audio: false });
    azulV = crearVideo(path.join(tmp, 'azul-vertical.mp4'), { w: 540, h: 960, dur: 6, color: 'blue', hz: 880 });
    v34 = crearVideo(path.join(tmp, 'v34.mp4'), { w: 600, h: 800, dur: 3, color: 'blue', caja: 160 });
  });

  test('F-8 un origen vertical 9:16 sale sin deformar (la caja cuadrada sigue siendo cuadrada) y uno 3:4 también', async () => {
    const c = C(), v916 = crearVideo(path.join(tmp, 'c916.mp4'), { w: 540, h: 960, dur: 3, color: 'blue', caja: 200 });
    await c.callTool('montar_short', { guion: G({ video: v916, nombre: 'v916', tramos: [{ desde: 0, hasta: 2, encuadre: 'recorte' }] }) });
    await c.callTool('montar_short', { guion: G({ video: v34, nombre: 'v34', tramos: [{ desde: 0, hasta: 2, encuadre: 'recorte' }] }) });
    const f916 = path.join(process.env.BEAGU_SHORTS_DIR, mp4s().find(f => f.includes('v916'))), f34 = path.join(process.env.BEAGU_SHORTS_DIR, mp4s().find(f => f.includes('v34')));
    const a = cajaBlanca(f916, 1), b = cajaBlanca(f34, 1);
    expect(a.ancho).toBeGreaterThan(392); expect(a.ancho).toBeLessThan(408); expect(Math.abs(a.ancho - a.alto)).toBeLessThan(6); // 200 px × 2
    expect(a.cx).toBeGreaterThan(530); expect(a.cx).toBeLessThan(550);
    expect(b.ancho).toBeGreaterThan(375); expect(b.ancho).toBeLessThan(393); expect(Math.abs(b.ancho - b.alto)).toBeLessThan(6); // 160 px × 2,4 = 384
    const s = sondear(f916).streams.find(x => x.codec_type === 'video'); expect([s.width, s.height]).toEqual([1080, 1920]);
  });

  test('F-8 un guion con tramos de varios vídeos y un plano de apoyo sobre la voz del primero: la imagen cambia y la voz sigue', async () => {
    const c = C();
    const g = G({ video: rojoH, nombre: 'multi', tramos: [{ desde: 0, hasta: 4, encuadre: 'recorte' }, { video: azulV, desde: 1, hasta: 3, encuadre: 'recorte' }],
      apoyo: [{ video: verdeH, desde: 0, hasta: 1.5, sobre: 0, en: 1 }] });
    const r = await c.callTool('montar_short', { guion: g });
    const txt = r.content.find(x => x.type === 'text').text; expect(txt).toContain('y 1 plano de apoyo (verde.mp4 0,0–1,5 en el 1,0 s)'); expect(txt).toContain('rojo.mp4 recorte 0,0–4,0 · azul-vertical.mp4 recorte 1,0–3,0');
    const f = path.join(process.env.BEAGU_SHORTS_DIR, mp4s()[0]), S = sondear(f);
    expect(+S.format.duration).toBeGreaterThan(5.9); expect(+S.format.duration).toBeLessThan(6.3);
    expect(rojo(pixel(f, 0.4, 540, 960))).toBe(true); // el tramo
    expect(verde(pixel(f, 1.8, 540, 960))).toBe(true); // el apoyo (de 1 a 2,5 s)
    expect(rojo(pixel(f, 3.2, 540, 960))).toBe(true); // otra vez el tramo
    expect(azul(pixel(f, 5, 540, 960))).toBe(true); // el segundo vídeo, vertical
    expect(S.streams.some(x => x.codec_type === 'audio')).toBe(true);
  });

  test('F-8 ver_short enseña el apoyo en su instante y el tramo en los demás; los errores dicen dónde', async () => {
    const c = C();
    const g = G({ video: rojoH, tramos: [{ desde: 0, hasta: 4 }], apoyo: [{ video: verdeH, desde: 0, hasta: 1.5, sobre: 0, en: 1 }] });
    const r = await c.callTool('ver_short', { guion: g, tiempos: [0.5, 1.5] });
    expect(r.content.find(x => x.type === 'image')).toBeTruthy(); expect(r.content.find(x => x.type === 'text').text).toContain('1 plano de apoyo');
    expect(c.atShort).toBeTruthy();
    await expect(c.callTool('ver_short', { guion: G({ video: rojoH, tramos: [{ desde: 0, hasta: 2 }, { video: path.join(tmp, 'no.mp4'), desde: 0, hasta: 2 }] }) })).rejects.toThrow(/tramos\[1\]: No existe el vídeo/);
    await expect(c.callTool('ver_short', { guion: G({ video: rojoH, tramos: [{ desde: 0, hasta: 2 }], apoyo: [{ video: verdeH, desde: 0, hasta: 1, sobre: 3 }] }) })).rejects.toThrow(/apoyo\[0\]: «sobre» tiene que ser el número del tramo/);
    // sin «video» en el guion pero con él en los tramos: vale
    const ok = await c.callTool('ver_short', { guion: G({ tramos: [{ video: rojoH, desde: 0, hasta: 2 }] }) });
    expect(ok.content.find(x => x.type === 'text').text).toContain('2,0 s en 1 tramo (recorte 0,0–2,0)');
    await expect(c.callTool('ver_short', { guion: G({ tramos: [{ desde: 0, hasta: 2 }] }) })).rejects.toThrow(/Falta «ruta»/);
  });

  test('F-8 crear_short_proyecto: un proxy por vídeo, el apoyo en una pista aparte sin sonido y la voz en A1', async () => {
    const c = C();
    const g = G({ video: rojoH, tramos: [{ desde: 0, hasta: 4 }, { video: azulV, desde: 1, hasta: 3 }], apoyo: [{ video: verdeH, desde: 0, hasta: 1.5, sobre: 0, en: 1 }],
      textos: [{ texto: 'HOLA', desde: 0.5, hasta: 2 }] });
    const t = await c.callTool('crear_short_proyecto', { guion: g });
    expect(t).toContain('Vídeos para la app'); expect(t).toContain('V2 = planos de apoyo (1, sin sonido propio)');
    const e = ordenes().pop().escena;
    expect(e.media).toHaveLength(3); expect(new Set(e.media.map(m => m.id)).size).toBe(3);
    const vids = e.layers.filter(L => L.type === 'video'), aud = e.layers.filter(L => L.type === 'audio');
    expect(vids.map(L => [L.pista, L.start, L.end])).toEqual([['V1', 0, 4], ['V1', 4, 6], ['V2', 1, 2.5]]);
    expect(new Set(vids.map(L => L.src)).size).toBe(3); expect(vids[2].silent).toBe(true); expect(vids[2].link).toBeUndefined();
    expect(aud.map(L => [L.pista, L.src, L.start, L.end])).toEqual([['A1', vids[0].src, 0, 4], ['A1', vids[1].src, 4, 6]]);
    expect(e.layers.find(L => L.type === 'text').pista).toBe('V3'); // los rótulos, encima del apoyo
    expect(vids[2].from).toBeCloseTo(0, 1);
    for (const m of e.media) expect(fs.existsSync(path.join(dir, 'app', m.file))).toBe(true);
  });

});

/* ---------- la app: copia de seguridad antes de editar un proyecto de Ana ---------- */
const APP = path.join(__dirname, '..');
function arrancar(puerto) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fo9-srv-')), app = path.join(d, 'app');
  fs.mkdirSync(path.join(app, 'dist'), { recursive: true }); fs.writeFileSync(path.join(app, 'dist', 'index.html'), '<!doctype html>HOLA');
  const proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: app, BEAGU_PUERTO: String(puerto), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') }, windowsHide: true });
  let salida = ''; proc.stdout.on('data', x => { salida += x; }); proc.stderr.on('data', x => { salida += x; });
  return { dir: d, copias: path.join(app, 'copias'), proc, puerto, salida: () => salida };
}
async function listo(S) {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${S.puerto}/api/estado`)).ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
  throw new Error('El servidor no arranca:\n' + S.salida());
}
async function puente(page, S) {
  await page.route(/\/copias\//, async route => {
    const rq = route.request(), u = new URL(rq.url()), headers = { ...rq.headers() };
    delete headers.host; delete headers['content-length']; headers.origin = `http://127.0.0.1:${S.puerto}`;
    await route.fulfill({ response: await route.fetch({ url: `http://127.0.0.1:${S.puerto}${u.pathname}${u.search}`, headers }) });
  });
}
test.describe('F-30 app: editar un proyecto de Ana guarda antes una copia', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ viewport: { width: 1440, height: 900 } });
  let S;
  test.beforeAll(async () => { S = arrancar(47651); await listo(S); });
  test.afterAll(() => { try { S.proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(S.dir, { recursive: true, force: true }); });
  const crear = (page, nombre, claude) => page.evaluate(async ([nombre, claude]) => {
    const ed = window.__CS.MODS.motion;
    await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', layers: [{ type: 'text', text: 'TEXTO VIEJO', x: 960, y: 540, size: 100, start: 0, end: 3, name: 'Titulo' }] }, nombre);
    if (claude) { ed.pclaude = true; }
    await ed.saveNow(); ed.T.setPlaying(false); return ed.pid;
  }, [nombre, claude]);
  const textoDe = (page, nombre) => page.evaluate(async n => { const { DB } = await import('/src/services/db.js'); const p = (await DB.all('projects')).find(r => r.name === n); return p ? p.doc.layers.map(L => L.text).join('|') : null; }, nombre);
  const copiasEnDisco = () => { try { return fs.readdirSync(S.copias).filter(f => f.endsWith('.json')); } catch (e) { return []; } };

  test('con aMano: primero la copia (con el texto viejo), después el cambio; el proyecto sigue siendo de Ana', async ({ page }) => {
    fs.rmSync(S.copias, { recursive: true, force: true });
    await puente(page, S); await abrirApp(page, 'motion');
    await crear(page, 'Hecho por Ana', false);
    const r = await page.evaluate(async () => { const ed = window.__CS.MODS.motion; return ed.editClaudeProject('Hecho por Ana', { capas: [{ capa: 'Titulo', text: 'TEXTO NUEVO' }] }, { aMano: true }); });
    expect(r).toMatchObject({ id: expect.any(String) });
    expect(await textoDe(page, 'Hecho por Ana')).toBe('TEXTO NUEVO');
    const cs = copiasEnDisco(); expect(cs).toHaveLength(1);
    const copia = JSON.parse(fs.readFileSync(path.join(S.copias, cs[0]), 'utf8'));
    expect(copia.proyectos.find(p => p.name === 'Hecho por Ana').doc.layers[0].text).toBe('TEXTO VIEJO'); // la copia es de ANTES del cambio
    const claude = await page.evaluate(async () => { const { DB } = await import('/src/services/db.js'); return (await DB.all('projects')).find(r => r.name === 'Hecho por Ana').claude; });
    expect(!!claude).toBe(false);
  });
  test('sin aMano un proyecto de Ana no se toca, y uno de Claude se edita sin copia previa', async ({ page }) => {
    fs.rmSync(S.copias, { recursive: true, force: true });
    await puente(page, S); await abrirApp(page, 'motion');
    await crear(page, 'Mio', false);
    const sin = await page.evaluate(async () => window.__CS.MODS.motion.editClaudeProject('Mio', { capas: [{ capa: 'Titulo', text: 'X' }] }, {}));
    expect(sin).toBeNull(); expect(await textoDe(page, 'Mio')).toBe('TEXTO VIEJO'); expect(copiasEnDisco()).toEqual([]);
    await crear(page, 'De Claude', true);
    const con = await page.evaluate(async () => window.__CS.MODS.motion.editClaudeProject('De Claude', { capas: [{ capa: 'Titulo', text: 'CAMBIADO' }] }));
    expect(con).toMatchObject({ id: expect.any(String) }); expect(await textoDe(page, 'De Claude')).toBe('CAMBIADO'); expect(copiasEnDisco()).toEqual([]); // solo hay copia con los de Ana
  });
  test('si no se puede hacer la copia (sin servidor de copias) no se edita nada', async ({ page }) => {
    await abrirApp(page, 'motion'); // sin puente: las peticiones a copias/ no llegan a ningún servidor de copias
    await crear(page, 'Sin copia', false);
    const msg = await page.evaluate(async () => { try { await window.__CS.MODS.motion.editClaudeProject('Sin copia', { capas: [{ capa: 'Titulo', text: 'NO' }] }, { aMano: true }); return ''; } catch (e) { return String(e.message || e); } });
    expect(msg).toMatch(/copia de seguridad previa/); expect(await textoDe(page, 'Sin copia')).toBe('TEXTO VIEJO');
  });
});
